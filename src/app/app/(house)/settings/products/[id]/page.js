import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getDb } from '@/server/db/client';
import { getProduct } from '@/server/services/catalog';
import { requirePage } from '@/server/session';
import { saveProductAction, toggleProductAction } from '../../../../actions';
import Form from '../../../../Form';
import PackageCard from '../PackageCard';
import PackageForm from '../PackageForm';
import ProductFields from '../ProductFields';

export async function generateMetadata({ params }) {
  const id = Number((await params).id);
  const product = Number.isInteger(id) && id > 0 ? await getProduct(getDb(), id) : null;
  return { title: product?.name ?? 'Product' };
}

export default async function Product({ params }) {
  await requirePage('settings.manage');
  const id = Number((await params).id);
  const product = Number.isInteger(id) && id > 0 ? await getProduct(getDb(), id) : null;
  if (!product) notFound();
  const offered = product.packages.filter((k) => k.active);
  const retired = product.packages.filter((k) => !k.active);
  return (
    <>
      <div className="head">
        <p><Link href="/app/settings">Settings</Link></p>
        <div className="row" style={{ alignItems: 'end' }}>
          <div>
            <h1>{product.name}</h1>
            <p>{product.active ? 'Can be booked' : 'Not offered: it cannot be added to new bookings'}</p>
          </div>
          <Form action={toggleProductAction}>
            <input type="hidden" name="id" value={product.id} />
            <input type="hidden" name="active" value={String(!product.active)} />
            <button className={`btn${product.active ? ' ghost light' : ' y'}`}>{product.active ? 'Deactivate product' : 'Activate product'}</button>
          </Form>
        </div>
      </div>
      <div className="body cols">
        <section><h2>Details</h2><Form action={saveProductAction} submit="Save changes"><ProductFields product={product} /></Form></section>
        <section style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
          <h2 style={{ margin: 0 }}>Packages</h2>
          <p className="muted" style={{ margin: 0 }}>
            For example 20 kg for ₱9,000. When the price changes, for example at Christmas, edit the package and change it back later.
            Bookings already made keep their price.
          </p>
          {offered.map((k) => <PackageCard key={k.id} productId={product.id} pkg={k} />)}
          {!offered.length && <p className="say">No package is offered, so staff type the price on each booking.</p>}
          <div className="card">
            <h3 style={{ margin: 0, fontSize: 20 }}>Add a package</h3>
            <PackageForm productId={product.id} />
          </div>
          {retired.length > 0 && (
            <>
              <h3 style={{ marginBottom: 0 }}>Not offered</h3>
              {retired.map((k) => <PackageCard key={k.id} productId={product.id} pkg={k} />)}
            </>
          )}
        </section>
      </div>
    </>
  );
}
