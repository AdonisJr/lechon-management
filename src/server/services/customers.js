import { and, asc, count, eq, ilike, isNull, ne, or } from 'drizzle-orm';
import { customers } from '../db/schema.js';
import { UserError } from '../errors.js';
import { audit } from './audit.js';

const PAGE_SIZE = 30;

/** "+63 917 123 4567", "0917-123-4567" and "9171234567" all become "09171234567". */
export function phoneKey(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (!digits) return null;
  if (/^63\d{10}$/.test(digits)) return `0${digits.slice(2)}`;
  if (/^9\d{9}$/.test(digits)) return `0${digits}`;
  return digits;
}

export async function listCustomers(db, { q = '', page = 1 } = {}) {
  const text = q.trim();
  const digits = /[a-z]/i.test(text) ? null : phoneKey(text);
  const where = and(
    isNull(customers.deletedAt),
    text ? or(
      ilike(customers.name, `%${text.replace(/[\\%_]/g, '\\$&')}%`),
      digits ? ilike(customers.phoneKey, `%${digits}%`) : undefined,
    ) : undefined,
  );
  const [{ total }] = await db.select({ total: count() }).from(customers).where(where);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(Math.max(1, page), pages);
  const rows = await db.select().from(customers).where(where)
    .orderBy(asc(customers.name), asc(customers.id)).limit(PAGE_SIZE).offset((current - 1) * PAGE_SIZE);
  return { rows, total, page: current, pages };
}

export async function getCustomer(db, id) {
  const [row] = await db.select().from(customers).where(and(eq(customers.id, id), isNull(customers.deletedAt)));
  return row ?? null;
}

/** Create a customer, or update one when id is given. force skips the duplicate phone warning. */
export async function saveCustomer(db, actor, { id, name, phone, address, notes }, { force = false } = {}) {
  const values = { name, phone: phone || null, phoneKey: phoneKey(phone), address: address || null, notes: notes || null };
  return db.transaction(async (tx) => {
    let before;
    if (id) {
      [before] = await tx.select().from(customers)
        .where(and(eq(customers.id, id), isNull(customers.deletedAt))).for('update');
      if (!before) throw new UserError('That customer no longer exists.');
    }
    if (values.phoneKey && !force && values.phoneKey !== before?.phoneKey) {
      const [same] = await tx.select({ name: customers.name }).from(customers).where(and(
        eq(customers.phoneKey, values.phoneKey), isNull(customers.deletedAt), id ? ne(customers.id, id) : undefined,
      )).limit(1);
      if (same) throw new UserError(`${same.name} already has this phone number.`, { confirm: 'Save anyway' });
    }
    const [after] = id
      ? await tx.update(customers).set(values).where(eq(customers.id, id)).returning()
      : await tx.insert(customers).values(values).returning();
    await audit(tx, { actor, action: id ? 'update' : 'create', module: 'customers', recordId: after.id, before, after });
    return after;
  });
}

/** Hide a customer. The record stays, so past bookings keep their name. */
export async function removeCustomer(db, actor, id) {
  await db.transaction(async (tx) => {
    const [row] = await tx.update(customers).set({ deletedAt: new Date() })
      .where(and(eq(customers.id, id), isNull(customers.deletedAt))).returning();
    if (!row) throw new UserError('That customer no longer exists.');
    await audit(tx, { actor, action: 'delete', module: 'customers', recordId: id, before: row });
  });
}
