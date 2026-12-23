import { asc, eq } from 'drizzle-orm';
import { laborDefaults } from '../../lib/labor.js';
import { paymentMethods, settings } from '../db/schema.js';
import { UserError, uniqueOr } from '../errors.js';
import { audit } from './audit.js';

const defaults = { businessName: 'Lechon House', requireFullPaymentBeforePickup: false, slaughterDaysBefore: 1, ...laborDefaults };

export async function getSettings(db) {
  const rows = await db.select().from(settings);
  return { ...defaults, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
}

export async function saveSettings(db, actor, values) {
  await db.transaction(async (tx) => {
    const before = await getSettings(tx);
    for (const key of Object.keys(defaults)) {
      const change = { value: values[key] ?? before[key], updatedBy: actor.id }; // a form without a key keeps it
      await tx.insert(settings).values({ key, ...change })
        .onConflictDoUpdate({ target: settings.key, set: { ...change, updatedAt: new Date() } });
    }
    await audit(tx, { actor, action: 'update', module: 'settings', before, after: values });
  });
}

export const listPaymentMethods = (db) => db.select().from(paymentMethods).orderBy(asc(paymentMethods.id));

export const addPaymentMethod = (db, actor, name) =>
  uniqueOr('That payment method already exists.', () => db.transaction(async (tx) => {
    const [after] = await tx.insert(paymentMethods).values({ name }).returning();
    await audit(tx, { actor, action: 'create', module: 'payment_methods', recordId: after.id, after });
  }));

export async function setPaymentMethodActive(db, actor, id, active) {
  await db.transaction(async (tx) => {
    const [after] = await tx.update(paymentMethods).set({ active }).where(eq(paymentMethods.id, id)).returning();
    if (!after) throw new UserError('That payment method no longer exists.');
    await audit(tx, { actor, action: active ? 'activate' : 'deactivate', module: 'payment_methods', recordId: id, after });
  });
}
