import { redirect } from 'next/navigation';
import { currentUser } from '@/server/session';
import { logInAction } from '../actions';
import Brand from '../Brand';
import Form from '../Form';

export const metadata = { title: 'Log in' };

export default async function LogIn() {
  if (await currentUser()) redirect('/app');
  return (
    <main className="login">
      <div className="card">
        <Brand href="/app/login" />
        <h1>Welcome back</h1>
        <p className="muted">Log in with the account your admin gave you.</p>
        <Form action={logInAction} submit="Log in">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="username" required autoFocus />
          <label htmlFor="password">Password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required />
        </Form>
      </div>
    </main>
  );
}
