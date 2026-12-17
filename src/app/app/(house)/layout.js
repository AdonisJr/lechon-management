import { can } from '@/lib/permissions';
import { requirePage } from '@/server/session';
import { menu } from '../menu';
import Nav from '../Nav';

export default async function Shell({ children }) {
  const user = await requirePage();
  const items = menu.filter((i) => !i.permission || can(user, i.permission));
  return (
    <div className="shell">
      <Nav items={items} user={user} />
      <main>{children}</main>
    </div>
  );
}
