import Link from 'next/link';
import { notFound } from 'next/navigation';
import { roles } from '@/lib/permissions';
import { getDb } from '@/server/db/client';
import { getUser } from '@/server/services/users';
import { requirePage } from '@/server/session';
import { resetPasswordAction, updateUserAction } from '../../../actions';
import Form from '../../../Form';
import RoleHelp from '../RoleHelp';

export default async function UserPage({ params }) {
  const me = await requirePage('users.manage');
  const id = Number((await params).id);
  const user = Number.isInteger(id) && id > 0 ? await getUser(getDb(), id) : null;
  if (!user) notFound();
  return (
    <>
      <div className="head"><p><Link href="/app/users">Users</Link></p><h1>{user.name}</h1></div>
      <div className="body cols">
        <Form action={updateUserAction} submit="Save changes">
          <input type="hidden" name="id" value={user.id} />
          <label htmlFor="name">Name</label><input id="name" name="name" defaultValue={user.name} required maxLength={80} />
          <label htmlFor="email">Email</label><input id="email" name="email" type="email" defaultValue={user.email} required />
          <label htmlFor="role">Role</label>
          <select id="role" name="role" defaultValue={user.role}>{Object.entries(roles).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}</select>
          <RoleHelp />
          <label className="check"><input type="checkbox" name="active" defaultChecked={user.active} /> Can log in</label>
          {user.id === me.id && <p className="muted">This is you. You cannot remove your own admin access.</p>}
        </Form>
        <section>
          <h2>Set a new password</h2>
          <p className="muted">For a forgotten password. It also unlocks the account and logs them out everywhere.</p>
          <Form action={resetPasswordAction} submit="Set password" reset>
            <input type="hidden" name="id" value={user.id} />
            <label htmlFor="password">New password</label>
            <input id="password" name="password" type="text" minLength={8} required autoComplete="new-password" />
          </Form>
        </section>
      </div>
    </>
  );
}
