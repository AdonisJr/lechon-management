import { notFound } from 'next/navigation';
import { formatDateTime } from '@/lib/manila';
import { getDb } from '@/server/db/client';
import { getCustomer } from '@/server/services/customers';
import { listBookings } from '@/server/services/bookings';
import { formatPesos } from '@/lib/money';
import { extrasText } from '@/lib/print';
import Link from 'next/link';
import { requirePage } from '@/server/session';
import { removeCustomerAction, saveCustomerAction } from '../../../actions';
import Form from '../../../Form';
import CustomerFields from '../CustomerFields';

export default async function Customer({ params }) {
  await requirePage('customers.manage');
  const id = Number((await params).id);
  const customer = Number.isInteger(id) && id > 0 ? await getCustomer(getDb(), id) : null;
  if (!customer) notFound();
  const theirs = (await listBookings(getDb(), { customerId: customer.id, perPage: 100 })).rows;
  return (
    <>
      <div className="head"><h1>{customer.name}</h1><p>Customer since {formatDateTime(customer.createdAt)}</p></div>
      <div className="body cols">
        <Form action={saveCustomerAction} submit="Save changes"><CustomerFields customer={customer} /></Form>
        <section>
          <h2>Bookings</h2>
          <div className="list">
            {theirs.map((b) => (
              <Link key={b.id} href={`/app/bookings/${b.id}`}>
                <span><b>{b.number}</b><br /><span className="muted">Pickup {formatDateTime(b.pickupAt)}{b.status === 'cancelled' ? ', cancelled' : ''}</span>{b.what && <><br /><span className="small">{b.what}</span></>}{extrasText(b.extras, b.discountCentavos) && <><br /><span className="small muted">{extrasText(b.extras, b.discountCentavos)}</span></>}</span>
                <span>{formatPesos(b.total)}</span>
              </Link>
            ))}
            {!theirs.length && <p className="muted">No bookings yet.</p>}
          </div>
          <p><Link className="btn y" href="/app/bookings/new">New booking</Link></p>
          <h2 style={{ marginTop: 32 }}>Remove</h2>
          <p className="muted">Hides the customer from lists. Their record is kept for history.</p>
          <Form action={removeCustomerAction} submit="Remove customer" danger confirm={`Remove ${customer.name}?`}>
            <input type="hidden" name="id" value={customer.id} />
          </Form>
        </section>
      </div>
    </>
  );
}
