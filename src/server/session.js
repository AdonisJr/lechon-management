import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { can } from '@/lib/permissions';
import { getDb } from './db/client.js';
import { userForToken } from './services/auth.js';

export const SESSION_COOKIE = 'lechon_session';

/** The logged-in user for this request, or null. Looked up once per request. */
export const currentUser = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return userForToken(getDb(), token);
});

/** For pages: the user, after sending visitors to login and others to Today. */
export async function requirePage(permission = 'dashboard.view') {
  const user = await currentUser();
  if (!user) redirect('/app/login');
  if (!can(user, permission)) redirect('/app');
  return user;
}
