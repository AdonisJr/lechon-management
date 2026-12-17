import { ZodError } from 'zod';
import { can } from '@/lib/permissions';
import { getDb } from './db/client.js';
import { UserError } from './errors.js';
import { currentUser } from './session.js';

/**
 * Runs a form action for a logged-in user who has the permission.
 * Returns { ok, message, to } on success, or { error, confirm } for the form to show.
 * Problems the person cannot fix are logged and shown as a general error.
 */
export async function run(permission, work) {
  const user = await currentUser();
  if (!user) return { error: 'Your session has ended. Log in again.', to: '/app/login' };
  if (!can(user, permission)) return { error: 'You do not have permission to do that.' };
  try {
    return { ok: true, ...(await work(getDb(), user)) };
  } catch (error) {
    if (error instanceof UserError) return { error: error.message, confirm: error.confirm };
    if (error instanceof ZodError) return { error: error.issues.map((i) => i.message).join(' ') };
    console.error(error);
    return { error: 'Something went wrong and nothing was saved. Try again.' };
  }
}
