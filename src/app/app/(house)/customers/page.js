import Link from 'next/link';
import { getDb } from '@/server/db/client';
import { listCustomers } from '@/server/services/customers';
import { requirePage } from '@/server/session';

export const metadata = { title: 'Customers' };

export default async function Customers({ searchParams }) {
  await requirePage('customers.manage');
  const { q = '', page = '1' } = await searchParams;
  const list = await listCustomers(getDb(), { q: String(q), page: Number(page) || 1 });
  const link = (p) => `/app/customers?${new URLSearchParams({ ...(q && { q }), page: p })}`;
  return (
    <>
      <div className="head row">
        <div><h1>Customers</h1><p>{list.total} {q ? `found for “${q}”` : 'saved'}</p></div>
        <Link className="btn y" href="/app/customers/new">Add customer</Link>
      </div>
      <div className="body">
        <form className="row" style={{ justifyContent: 'flex-start' }} role="search">
          <label htmlFor="q" className="sr-only">Search by name or phone</label>
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Search by name or phone" style={{ maxWidth: 420 }} />
          <button className="btn">Search</button>
          {q && <Link href="/app/customers">Clear</Link>}
        </form>
        <div className="list">
          {list.rows.map((c) => (
            <Link key={c.id} href={`/app/customers/${c.id}`}>
              <b>{c.name}</b><span className="muted">{c.phone ?? 'No phone'}</span>
            </Link>
          ))}
          {!list.rows.length && <p>{q ? 'No customer matches that search.' : 'No customers yet. Add the first one.'}</p>}
        </div>
        {list.pages > 1 && (
          <nav className="pager" aria-label="Pages">
            {list.page > 1 && <Link className="btn ghost" href={link(list.page - 1)}>Previous</Link>}
            <span>Page {list.page} of {list.pages}</span>
            {list.page < list.pages && <Link className="btn ghost" href={link(list.page + 1)}>Next</Link>}
          </nav>
        )}
      </div>
    </>
  );
}
