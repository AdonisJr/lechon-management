import { eq } from 'drizzle-orm';
import { animalStatusHistory, animals } from '../db/schema.js';

/** Move an animal to a new status and record who did it. Runs inside the caller's transaction. */
export async function setStatus(tx, actor, animal, toStatus, remarks) {
  await tx.update(animals).set({ status: toStatus }).where(eq(animals.id, animal.id));
  await tx.insert(animalStatusHistory).values({ animalId: animal.id, fromStatus: animal.status, toStatus, userId: actor.id, remarks: remarks || null });
}
