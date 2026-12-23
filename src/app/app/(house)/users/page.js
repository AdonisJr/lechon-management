import Link from 'next/link';
import { roleLabel, roles } from '@/lib/permissions';
import { getDb } from '@/server/db/client';
import { listUsers } from '@/server/services/users';
import { requirePage } from '@/server/session';
import { createUserAction } from '../../actions';
import Form from '../../Form';
import RoleHelp from './RoleHelp';

export const metadata = { title: 'Users' };

export default async function Users() {
  await requirePage('users.manage');
  const people = await listUsers(getDb());
  return (
    <>
      <div className="head"><h1>Users</h1><p>Each person has a role: Staff run the work, Front desk takes bookings, payments and slaughterhouse tags, and Admins can also change settings and users.</p></div>
      <div className="body cols">
        <section className="list">
          {people.map((u) => (
            <Link key={u.id} href={`/app/users/${u.id}`}>
              <span><b>{u.name}</b><br /><span className="muted">{u.email}</span></span>
              <span>{u.active ? <span className={`pill${u.role === 'admin' ? ' y' : ''}`}>{roleLabel(u.role)}</span> : <span className="pill off">Deactivated</span>}</span>
            </Link>
          ))}
        </section>
        <section>
          <h2>Add a person</h2>
          <Form action={createUserAction} submit="Create account">
            <label htmlFor="name">Name</label><input id="name" name="name" required maxLength={80} />
            <label htmlFor="email">Email</label><input id="email" name="email" type="email" required autoComplete="off" />
            <label htmlFor="role">Role</label>
            <select id="role" name="role" defaultValue="staff">{Object.entries(roles).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}</select>
            <RoleHelp />
            <label htmlFor="password">Starting password</label>
            <input id="password" name="password" type="text" minLength={8} required autoComplete="new-password" />
            <p className="muted">Give it to them in person. They can change it on their Account page.</p>
          </Form>
        </section>
      </div>
    </>
  );
}
