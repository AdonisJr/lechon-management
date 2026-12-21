import { roleLabel } from '@/lib/permissions';
import { requirePage } from '@/server/session';
import { changeOwnPasswordAction } from '../../actions';
import Form from '../../Form';

export const metadata = { title: 'Account' };

export default async function Account() {
  const user = await requirePage();
  return (
    <>
      <div className="head"><h1>{user.name}</h1><p>{user.email}, {roleLabel(user.role).toLowerCase()}</p></div>
      <div className="body">
        <section className="narrow">
          <h2>Change your password</h2>
          <Form action={changeOwnPasswordAction} submit="Change password" reset>
            <label htmlFor="current">Current password</label>
            <input id="current" name="current" type="password" required autoComplete="current-password" />
            <label htmlFor="password">New password, at least 8 characters</label>
            <input id="password" name="password" type="password" minLength={8} required autoComplete="new-password" />
          </Form>
        </section>
      </div>
    </>
  );
}
