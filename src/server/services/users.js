import bcrypt from 'bcryptjs';
import { and, asc, eq } from 'drizzle-orm';
import { sessions, users } from '../db/schema.js';
import { UserError, uniqueOr } from '../errors.js';
import { audit } from './audit.js';
import { hashPassword } from './auth.js';

const visible = {
  id: users.id, name: users.name, email: users.email, role: users.role, active: users.active, createdAt: users.createdAt,
};
const emailTaken = 'Someone already uses that email.';

export const listUsers = (db) => db.select(visible).from(users).orderBy(asc(users.name));

export async function getUser(db, id) {
  const [user] = await db.select(visible).from(users).where(eq(users.id, id));
  return user ?? null;
}

export async function createUser(db, actor, { name, email, role, password }) {
  const passwordHash = await hashPassword(password);
  return uniqueOr(emailTaken, () => db.transaction(async (tx) => {
    const [user] = await tx.insert(users)
      .values({ name, email: email.toLowerCase(), role, passwordHash }).returning(visible);
    await audit(tx, { actor, action: 'create', module: 'users', recordId: user.id, after: user });
    return user;
  }));
}

export async function updateUser(db, actor, id, { name, email, role, active }) {
  return uniqueOr(emailTaken, () => db.transaction(async (tx) => {
    // Lock the active admins so two people cannot remove the last two at the same time.
    const admins = await tx.select({ id: users.id }).from(users)
      .where(and(eq(users.role, 'admin'), eq(users.active, true))).orderBy(users.id).for('update');
    const [before] = await tx.select(visible).from(users).where(eq(users.id, id)).for('update');
    if (!before) throw new UserError('That user no longer exists.');
    const stopsBeingAdmin = admins.some((a) => a.id === id) && (role !== 'admin' || !active);
    if (stopsBeingAdmin && id === actor.id) throw new UserError('You cannot remove your own admin access.');
    if (stopsBeingAdmin && admins.length === 1) throw new UserError('There must be at least one active admin.');

    const [after] = await tx.update(users)
      .set({ name, email: email.toLowerCase(), role, active }).where(eq(users.id, id)).returning(visible);
    if (!active) await tx.delete(sessions).where(eq(sessions.userId, id));
    await audit(tx, { actor, action: 'update', module: 'users', recordId: id, before, after });
    return after;
  }));
}

/** Set a new password, unlock the account and end every session it had. */
async function setPassword(db, actor, id, password, action) {
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    const changed = await tx.update(users).set({ passwordHash, failedLogins: 0, lockedUntil: null })
      .where(eq(users.id, id)).returning({ id: users.id });
    if (!changed.length) throw new UserError('That user no longer exists.');
    await tx.delete(sessions).where(eq(sessions.userId, id));
    await audit(tx, { actor, action, module: 'users', recordId: id });
  });
}

export const resetPassword = (db, actor, id, password) => setPassword(db, actor, id, password, 'reset_password');

export async function changeOwnPassword(db, actor, { current, password }) {
  const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, actor.id));
  if (!row || !(await bcrypt.compare(current, row.hash))) throw new UserError('Your current password is wrong.');
  await setPassword(db, actor, actor.id, password, 'change_password');
}
