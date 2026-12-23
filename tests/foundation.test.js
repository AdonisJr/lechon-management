import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { formatDay, isDay, manilaDay } from '../src/lib/manila.js';
import { formatPesos, parsePesos } from '../src/lib/money.js';
import { can, roleLabel } from '../src/lib/permissions.js';
import { menu } from '../src/app/app/menu.js';
import { read } from '../src/server/forms.js';
import { activityLogs, customers, sessions, users } from '../src/server/db/schema.js';
import { seed } from '../src/server/db/seed.js';
import { logIn, logOut, userForToken } from '../src/server/services/auth.js';
import { listProducts, packagesFor, savePackage, saveProduct, setPackageActive, setProductActive } from '../src/server/services/catalog.js';
import { listCustomers, phoneKey, removeCustomer, saveCustomer } from '../src/server/services/customers.js';
import { addPaymentMethod, getSettings, saveSettings } from '../src/server/services/settings.js';
import { changeOwnPassword, createUser, resetPassword, updateUser } from '../src/server/services/users.js';
import { testDb } from './helpers.js';

const { db, admin } = await testDb();
const login = (email, password) => logIn(db, { email, password });

test('money is exact and rejects bad input', () => {
  assert.equal(parsePesos('₱9,000.50'), 900050);
  assert.equal(parsePesos('0.1'), 10);
  for (const bad of ['', '-5', '1.234', 'abc', '1e5']) assert.equal(parsePesos(bad), null);
  assert.equal(formatPesos(900000), '₱9,000');
  assert.equal(formatPesos(900050), '₱9,000.50');
});

test('days follow Manila time', () => {
  assert.equal(manilaDay(new Date('2026-12-15T23:00:00Z')), '2026-12-16');
  assert.equal(formatDay('2026-12-20'), 'December 20, 2026');
  assert.equal(isDay('2026-02-30'), false);
});

test('staff are limited to their permissions', () => {
  assert.equal(can({ role: 'staff' }, 'customers.manage'), true);
  assert.equal(can({ role: 'staff' }, 'users.manage'), false);
  assert.equal(can({ role: 'admin' }, 'users.manage'), true);
  assert.equal(can(null, 'dashboard.view'), false);
});

test('front desk sees Today, Bookings, Customers, Slaughterhouse and Payments, and takes money', async () => {
  const desk = { role: 'front_desk' };
  for (const p of ['dashboard.view', 'bookings.manage', 'customers.manage', 'payments.record', 'slaughterhouse.manage']) assert.equal(can(desk, p), true, p);
  for (const p of ['preparation.manage', 'cooking.manage', 'pickup.manage', 'reports.view', 'settings.manage', 'users.manage', 'bookings.cancel']) {
    assert.equal(can(desk, p), false, p);
  }
  assert.deepEqual(menu.filter((i) => !i.permission || can(desk, i.permission)).map((i) => i.label), ['Today', 'Bookings', 'Customers', 'Slaughterhouse', 'Payments']);
  assert.equal(can({ role: 'staff' }, 'reports.view'), true, 'staff still see Reports');
  assert.equal(can({ role: 'someone' }, 'dashboard.view'), false, 'an unknown role sees nothing');
  assert.equal(roleLabel('front_desk'), 'Front desk');
  const desker = await createUser(db, admin, { name: 'Joy', email: 'joy@test.com', role: 'front_desk', password: 'password-9' });
  assert.equal(desker.role, 'front_desk');
  const fd = new FormData();
  for (const [k, v] of Object.entries({ name: 'Joy', email: 'joy@test.com', role: 'front_desk', active: 'on' })) fd.set(k, v);
  assert.equal(read(fd, 'user').role, 'front_desk');
  fd.set('role', 'owner');
  assert.throws(() => read(fd, 'user'), /Pick a role/);
});

test('login, session and logout', async () => {
  const { token } = await login(' ANA@test.com ', 'password-1');
  assert.equal((await userForToken(db, token)).id, admin.id);
  assert.equal((await db.select().from(sessions)).some((s) => s.id === token), false);
  await logOut(db, token);
  assert.equal(await userForToken(db, token), null);
  assert.equal(await userForToken(db, 'made-up'), null);
});

test('expired sessions stop working', async () => {
  const { token } = await login('ana@test.com', 'password-1');
  await db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) });
  assert.equal(await userForToken(db, token), null);
});

test('five wrong passwords lock the account, and a reset unlocks it', async () => {
  const user = await createUser(db, admin, { name: 'Lito', email: 'lito@test.com', role: 'staff', password: 'password-2' });
  for (let i = 0; i < 5; i++) await assert.rejects(login('lito@test.com', 'wrong'), /Wrong email or password/);
  await assert.rejects(login('lito@test.com', 'password-2'), /Too many/);
  await resetPassword(db, admin, user.id, 'password-3');
  await login('lito@test.com', 'password-3');
});

test('deactivating a user ends their session and blocks login', async () => {
  const user = await createUser(db, admin, { name: 'Bea', email: 'bea@test.com', role: 'staff', password: 'password-4' });
  const { token } = await login('bea@test.com', 'password-4');
  await updateUser(db, admin, user.id, { ...user, active: false });
  assert.equal(await userForToken(db, token), null);
  await assert.rejects(login('bea@test.com', 'password-4'), /Wrong email or password/);
});

test('admins cannot lock everyone out, and emails are unique', async () => {
  await assert.rejects(updateUser(db, admin, admin.id, { ...admin, role: 'staff' }), /your own admin access/);
  await assert.rejects(updateUser(db, { id: 999 }, admin.id, { ...admin, active: false }), /at least one active admin/);
  await assert.rejects(createUser(db, admin, { name: 'X', email: 'ANA@test.com', role: 'staff', password: 'password-5' }), /already uses that email/);
});

test('changing your own password needs the current one', async () => {
  await assert.rejects(changeOwnPassword(db, admin, { current: 'nope', password: 'password-9' }), /current password is wrong/);
  await changeOwnPassword(db, admin, { current: 'password-1', password: 'password-9' });
  await login('ana@test.com', 'password-9');
});

test('passwords are hashed and never reach the activity log', async () => {
  for (const u of await db.select().from(users)) assert.match(u.passwordHash, /^\$2/);
  const logs = JSON.stringify(await db.select().from(activityLogs));
  assert.equal(/\$2[aby]\$|passwordHash|password-\d/.test(logs), false);
});

test('customers: phone formats match, duplicates warn, search and soft delete work', async () => {
  for (const p of ['+63 917 123 4567', '0917-123-4567', '9171234567']) assert.equal(phoneKey(p), '09171234567');
  const juan = await saveCustomer(db, admin, { name: 'Juan Dela Cruz', phone: '0917 123 4567' });
  const twin = { name: 'Maria', phone: '+639171234567' };
  await assert.rejects(saveCustomer(db, admin, twin), (e) => /Juan Dela Cruz already/.test(e.message) && e.confirm === 'Save anyway');
  const maria = await saveCustomer(db, admin, twin, { force: true });
  await saveCustomer(db, admin, { ...maria, name: 'Maria Cruz' }); // unchanged phone does not warn again

  const names = async (q) => (await listCustomers(db, { q })).rows.map((r) => r.name);
  assert.deepEqual(await names('dela'), ['Juan Dela Cruz']);
  assert.deepEqual(await names('0917-123'), ['Juan Dela Cruz', 'Maria Cruz']);
  assert.deepEqual(await names('%'), []);

  await removeCustomer(db, admin, juan.id);
  assert.deepEqual(await names('dela'), []);
  assert.equal((await db.select().from(customers).where(eq(customers.id, juan.id))).length, 1);
});

test('packages can be edited, deactivated and activated again', async () => {
  await seed(db);
  await seed(db); // safe to repeat
  const all = await listProducts(db);
  assert.equal(all.length, 5);
  const pig = all.find((p) => p.name === 'Whole pig');
  assert.equal(pig.packages.length, 1);
  const [pkg] = pig.packages;
  const offers = async (service = 'ORDER') =>
    (await packagesFor(db, { productId: pig.id, service })).map((p) => [p.kilos, p.priceCentavos]);
  assert.deepEqual(await offers(), [[20, 900000]]);

  // Christmas: same price, fewer kilos. Edit the package, change it back later.
  await savePackage(db, admin, { id: pkg.id, service: 'ORDER', kilos: 18, priceCentavos: 900000 });
  assert.deepEqual(await offers(), [[18, 900000]]);

  await setPackageActive(db, admin, pkg.id, false);
  assert.deepEqual(await offers(), []);
  await setPackageActive(db, admin, pkg.id, true);
  assert.deepEqual(await offers(), [[18, 900000]]);

  await savePackage(db, admin, { productId: pig.id, service: 'LABOR', kilos: null, priceCentavos: 250000 });
  assert.deepEqual(await offers('LABOR'), [[null, 250000]]);

  await setProductActive(db, admin, pig.id, false);
  assert.deepEqual(await offers(), []);
  await setProductActive(db, admin, pig.id, true);
  assert.equal((await listProducts(db)).find((p) => p.id === pig.id).active, true);
  await assert.rejects(saveProduct(db, admin, { name: 'TURKEY', cookingMinutes: 60 }), /already a product/);
});

test('settings have defaults and changes are logged with old values', async () => {
  assert.equal((await getSettings(db)).requireFullPaymentBeforePickup, false);
  await saveSettings(db, admin, { businessName: 'Test', requireFullPaymentBeforePickup: true });
  assert.equal((await getSettings(db)).businessName, 'Test');
  const [log] = await db.select().from(activityLogs).where(eq(activityLogs.module, 'settings'));
  assert.equal(log.oldValues.businessName, 'Lechon House');
  assert.equal(log.userId, admin.id);
  await assert.rejects(addPaymentMethod(db, admin, 'gcash'), /already exists/);
});
