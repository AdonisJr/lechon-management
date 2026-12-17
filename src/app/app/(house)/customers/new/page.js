import { requirePage } from '@/server/session';
import { saveCustomerAction } from '../../../actions';
import Form from '../../../Form';
import CustomerFields from '../CustomerFields';

export const metadata = { title: 'Add customer' };

export default async function NewCustomer() {
  await requirePage('customers.manage');
  return (
    <>
      <div className="head"><h1>Add customer</h1></div>
      <div className="body"><Form action={saveCustomerAction} submit="Save customer" className="narrow"><CustomerFields /></Form></div>
    </>
  );
}
