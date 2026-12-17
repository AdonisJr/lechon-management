import { requirePage } from '@/server/session';
import { saveProductAction } from '../../../../actions';
import Form from '../../../../Form';
import ProductFields from '../ProductFields';

export const metadata = { title: 'Add product' };

export default async function NewProduct() {
  await requirePage('settings.manage');
  return (
    <>
      <div className="head"><h1>Add product</h1><p>You can add its packages next.</p></div>
      <div className="body"><Form action={saveProductAction} submit="Save product" className="narrow"><ProductFields /></Form></div>
    </>
  );
}
