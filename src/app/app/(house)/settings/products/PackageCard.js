import { packageLabel } from '@/lib/catalog';
import { formatPesos } from '@/lib/money';
import { togglePackageAction } from '../../../actions';
import Form from '../../../Form';
import PackageForm from './PackageForm';

/** One package as staff see it, with Edit and Activate or Deactivate. */
export default function PackageCard({ productId, pkg }) {
  return (
    <div className={`card pkg${pkg.active ? '' : ' off'}`}>
      <div className="row">
        <span>
          <b>{packageLabel(pkg, formatPesos)}</b> <span className="muted">· {pkg.service}</span><br />
          <span className={`pill${pkg.active ? ' y' : ' off'}`}>{pkg.active ? 'Offered' : 'Not offered'}</span>
        </span>
        <Form action={togglePackageAction}>
          <input type="hidden" name="id" value={pkg.id} />
          <input type="hidden" name="active" value={String(!pkg.active)} />
          <button className="btn ghost">{pkg.active ? 'Deactivate' : 'Activate'}</button>
        </Form>
      </div>
      <details className="more">
        <summary>Edit</summary>
        <PackageForm productId={productId} pkg={pkg} />
      </details>
    </div>
  );
}
