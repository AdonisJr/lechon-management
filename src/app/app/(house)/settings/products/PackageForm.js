import { pesosInput } from '@/lib/money';
import { savePackageAction } from '../../../actions';
import Form from '../../../Form';

/** The fields of one package: ORDER or LABOR, kilos and price. Used to add one and to edit one. */
export default function PackageForm({ productId, pkg }) {
  const key = pkg ? `p${pkg.id}` : 'new';
  return (
    <Form action={savePackageAction} submit={pkg ? 'Save package' : 'Add package'} reset={!pkg}>
      <input type="hidden" name="productId" value={productId} />
      {pkg && <input type="hidden" name="id" value={pkg.id} />}
      <div className="grid3">
        <div>
          <label htmlFor={`${key}-service`}>Service</label>
          <select id={`${key}-service`} name="service" defaultValue={pkg?.service ?? 'ORDER'}>
            <option value="ORDER">ORDER</option><option value="LABOR">LABOR</option>
          </select>
        </div>
        <div>
          <label htmlFor={`${key}-kilos`}>Kilos</label>
          <input id={`${key}-kilos`} name="kilos" inputMode="decimal" defaultValue={pkg?.kilos ?? ''} placeholder="None" />
        </div>
        <div>
          <label htmlFor={`${key}-price`}>Price, ₱</label>
          <input id={`${key}-price`} name="price" inputMode="decimal" defaultValue={pesosInput(pkg?.priceCentavos)} required />
        </div>
      </div>
    </Form>
  );
}
