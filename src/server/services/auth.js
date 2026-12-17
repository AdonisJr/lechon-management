import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { and, eq, gt, lt, sql } from 'drizzle-orm';
import { sessions, users } from '../db/schema.js';
import { UserError } from '../errors.js';
import { audit } from './audit.js';

const SESSION_DAYS = 7;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const hashToken = (token) => createHash('sha256').update(token).digest('hex');
export const hashPassword = (password) => bcrypt.hash(password, 12);

// Compared when the email is unknown, so response time does not reveal who has an account.
let decoy;

/** Check the email and password and open a session. Returns the secret for the cookie. */
export async function logIn(db, { email, password }) {
  const [user] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  const matches = await bcrypt.compare(password, user?.passwordHash ?? (decoy ??= await hashPassword('decoy')));

  if (user?.lockedUntil && user.lockedUntil > new Date()) {
    throw new UserError(`Too many wrong passwords. Try again in ${LOCK_MINUTES} minutes.`);
  }
  if (!user || !matches || !user.active) {
    if (user && !matches) {
      const failures = sql`${users.failedLogins} + 1`;
      await db.update(users).set({
        failedLogins: sql`case when ${failures} >= ${MAX_FAILURES}::int then 0 else ${failures} end`,
        lockedUntil: sql`case when ${failures} >= ${MAX_FAILURES}::int then now() + make_interval(mins => ${LOCK_MINUTES}::int) end`,
      }).where(eq(users.id, user.id));
    }
    throw new UserError('Wrong email or password.');
  }

  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ failedLogins: 0, lockedUntil: null }).where(eq(users.id, user.id));
    await tx.delete(sessions).where(lt(sessions.expiresAt, new Date()));
    await tx.insert(sessions).values({ id: hashToken(token), userId: user.id, expiresAt });
    await audit(tx, { actor: user, action: 'login', module: 'users', recordId: user.id });
  });
  return { token, expiresAt };
}

/** The active user behind a cookie, or null. */
export async function userForToken(db, token) {
  if (!token) return null;
  const [user] = await db
    .select({ id: users.id, name: users.name, email: users.email, role: users.role })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, hashToken(token)), gt(sessions.expiresAt, new Date()), eq(users.active, true)));
  return user ?? null;
}

export async function logOut(db, token) {
  if (token) await db.delete(sessions).where(eq(sessions.id, hashToken(token)));
}
