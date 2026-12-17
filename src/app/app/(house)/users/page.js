import Link from 'next/link';
import { getDb } from '@/server/db/client';
import { listUsers } from '@/server/services/users';
import { requirePage } from '@/server/session';
import { createUserAction } from '../../actions';
import Form from '../../Form';

export const metadata = { title: 'Users' };

export default async function Users() {
  await requirePage('users.manage');
  const people = await listUsers(getDb());
  return (
    <>
      <div className="head"><h1>Users</h1><p>Staff can take bookings and update work. Admins can also change settings and users.</p></div>
      <div className="body cols">
        <section className="list">
          {people.map((u) => (
            <Link key={u.id} href={`/app/users/${u.id}`}>
              <span><b>{u.name}</b><br /><span className="muted">{u.email}</span></span>
              <span>{u.active ? <span className={`pill${u.role === 'admin' ? ' y' : ''}`}>{u.role === 'admin' ? 'Admin' : 'Staff'}</span> : <span className="pill off">Deactivated</span>}</span>
            </Link>
          ))}
        </section>
        <section>
          <h2>Add a person</h2>
          <Form action={createUserAction} submit="Create account">
            <label htmlFor="name">Name</label><input id="name" name="name" required maxLength={80} />
            <label htmlFor="email">Email</label><input id="email" name="email" type="email" required autoComplete="off" />
            <label htmlFor="role">Role</label>
            <select id="role" name="role" defaultValue="staff"><option value="staff">Staff</option><option value="admin">Admin</option></select>
            <label htmlFor="password">Starting password</label>
            <input id="password" name="password" type="text" minLength={8} required autoComplete="new-password" />
            <p className="muted">Give it to them in person. They can change it on their Account page.</p>
          </Form>
        </section>
      </div>
    </>
  );
}
