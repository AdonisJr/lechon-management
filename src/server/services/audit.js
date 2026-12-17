import { activityLogs } from '../db/schema.js';

const hidden = new Set(['passwordHash', 'failedLogins', 'lockedUntil', 'createdAt', 'updatedAt', 'phoneKey']);
const clean = (row) => row && Object.fromEntries(Object.entries(row).filter(([key]) => !hidden.has(key)));

/** Record a change. Pass the transaction that makes the change, so both are saved or neither is. */
export async function audit(tx, { actor, action, module, recordId, before, after }) {
  await tx.insert(activityLogs).values({
    userId: actor?.id ?? null,
    action,
    module,
    recordId: recordId == null ? null : String(recordId),
    oldValues: clean(before) ?? null,
    newValues: clean(after) ?? null,
  });
}
