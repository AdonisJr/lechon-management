import Link from 'next/link';
import { formatPesos, pesosInput } from '@/lib/money';
import { getDb } from '@/server/db/client';
import { listProducts } from '@/server/services/catalog';
import { getSettings, listPaymentMethods } from '@/server/services/settings';
import { listSlots } from '@/server/services/cooking';
import { listSlaughterhouses } from '@/server/services/slaughterhouse';
import { requirePage } from '@/server/session';
import {
  addPaymentMethodAction, saveSettingsAction, saveSlaughterhouseAction, saveSlotAction, togglePaymentMethodAction, toggleProductAction,
  toggleSlaughterhouseAction, toggleSlotAction,
} from '../../actions';
import Form from '../../Form';

export const metadata = { title: 'Settings' };

const offer = (k) => `${k.service} ${k.kilos ? `${k.kilos} kg ` : ''}${formatPesos(k.priceCentavos)}`;

function SlaughterhouseFields({ house = {} }) {
  const key = house.id ?? 'new';
  return (
    <>
      <label htmlFor={`sh-name-${key}`}>Name</label>
      <input id={`sh-name-${key}`} name="name" defaultValue={house.name ?? ''} required maxLength={80} />
      <div className="grid2">
        <div><label htmlFor={`sh-addr-${key}`}>Address</label><input id={`sh-addr-${key}`} name="address" defaultValue={house.address ?? ''} maxLength={200} /></div>
        <div><label htmlFor={`sh-tel-${key}`}>Contact number</label><input id={`sh-tel-${key}`} name="contactNumber" type="tel" defaultValue={house.contactNumber ?? ''} maxLength={40} /></div>
      </div>
    </>
  );
}

function SlotFields({ slot = {} }) {
  const key = slot.id ?? 'new';
  return (
    <>
      <div className="grid3">
        <div><label htmlFor={`sl-name-${key}`}>Name</label><input id={`sl-name-${key}`} name="name" defaultValue={slot.name ?? ''} required maxLength={40} placeholder="Slot 1" /></div>
        <div>
          <label htmlFor={`sl-size-${key}`}>Size</label>
          <select id={`sl-size-${key}`} name="size" defaultValue={slot.size ?? 'large'}>
            <option value="large">Large</option>
            <option value="small">Small</option>
          </select>
        </div>
        <div><label htmlFor={`sl-cap-${key}`}>Holds at once</label><input id={`sl-cap-${key}`} name="capacity" type="number" min={1} max={50} defaultValue={slot.capacity ?? 5} required /></div>
      </div>
      <label htmlFor={`sl-notes-${key}`}>Notes</label>
      <input id={`sl-notes-${key}`} name="notes" defaultValue={slot.notes ?? ''} maxLength={200} placeholder="Optional" />
    </>
  );
}

export default async function Settings() {
  await requirePage('settings.manage');
  const db = getDb();
  const [products, methods, values, houses, slots] = await Promise.all([listProducts(db), listPaymentMethods(db), getSettings(db), listSlaughterhouses(db), listSlots(db)]);
  return (
    <>
      <div className="head"><h1>Settings</h1><p>Only admins can see this page. Every change is logged.</p></div>
      <div className="body">
        <section>
          <div className="row"><h2>Products and packages</h2><Link className="btn ghost" href="/app/settings/products/new">Add product</Link></div>
          <div className="plist">
            {products.map((p) => {
              const offered = p.packages.filter((k) => k.active);
              return (
                <div className={`card prod${p.active ? '' : ' off'}`} key={p.id}>
                  <div>
                    <Link href={`/app/settings/products/${p.id}`}><b>{p.name}</b></Link>{' '}
                    <span className={`pill${p.active ? ' y' : ' off'}`}>{p.active ? 'Can be booked' : 'Inactive'}</span>
                    <p className="muted" style={{ margin: '4px 0 0' }}>
                      Cooks {Math.floor(p.cookingMinutes / 60)} h{p.cookingMinutes % 60 ? ` ${p.cookingMinutes % 60} min` : ''}
                      {p.needsSlaughterhouse ? ' · goes to the slaughterhouse' : ''}{p.laborByWeight ? ' · LABOR priced by weight' : ''}
                    </p>
                    <p style={{ margin: '4px 0 0' }}>{offered.length ? offered.map(offer).join(' · ') : <span className="muted">No package: price typed on each booking</span>}</p>
                  </div>
                  <div className="btns">
                    <Link className="btn ghost" href={`/app/settings/products/${p.id}`}>Edit</Link>
                    <Form action={toggleProductAction}>
                      <input type="hidden" name="id" value={p.id} />
                      <input type="hidden" name="active" value={String(!p.active)} />
                      <button className="btn ghost">{p.active ? 'Deactivate' : 'Activate'}</button>
                    </Form>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section id="slaughterhouses">
          <h2>Slaughterhouses</h2>
          <p className="muted" style={{ marginTop: 0 }}>Where animals are slaughtered. With only one active, staff never have to pick.</p>
          <div className="plist">
            {houses.map((h) => (
              <div className={`card prod${h.active ? '' : ' off'}`} key={h.id}>
                <div>
                  <b>{h.name}</b> <span className={`pill${h.active ? ' y' : ' off'}`}>{h.active ? 'In use' : 'Inactive'}</span>
                  <p className="muted" style={{ margin: '4px 0 0' }}>{[h.address, h.contactNumber].filter(Boolean).join(' · ') || 'No address or number yet'}</p>
                  <details className="more">
                    <summary>Edit</summary>
                    <Form action={saveSlaughterhouseAction} submit="Save slaughterhouse">
                      <input type="hidden" name="id" value={h.id} />
                      <SlaughterhouseFields house={h} />
                    </Form>
                  </details>
                </div>
                <div className="btns">
                  <Form action={toggleSlaughterhouseAction}>
                    <input type="hidden" name="id" value={h.id} />
                    <input type="hidden" name="active" value={String(!h.active)} />
                    <button className="btn ghost">{h.active ? 'Deactivate' : 'Activate'}</button>
                  </Form>
                </div>
              </div>
            ))}
            <div className="card">
              <h3 style={{ margin: 0, fontSize: 18 }}>Add a slaughterhouse</h3>
              <Form action={saveSlaughterhouseAction} submit="Add slaughterhouse" reset><SlaughterhouseFields /></Form>
            </div>
          </div>
        </section>

        <section id="slots">
          <h2>Cooking slots</h2>
          <p className="muted" style={{ marginTop: 0 }}>Each roaster or pit. "Holds at once" is how many animals can cook in it at the same moment; the size is a note for staff.</p>
          <div className="plist">
            {slots.map((sl) => (
              <div className={`card prod${sl.active ? '' : ' off'}`} key={sl.id}>
                <div>
                  <b>{sl.name}</b> <span className={`pill${sl.active ? ' y' : ' off'}`}>{sl.active ? 'In use' : 'Inactive'}</span>
                  <p className="muted" style={{ margin: '4px 0 0' }}>{sl.size === 'small' ? 'Small' : 'Large'} · holds {sl.capacity} at once{sl.notes ? ` · ${sl.notes}` : ''}</p>
                  <details className="more">
                    <summary>Edit</summary>
                    <Form action={saveSlotAction} submit="Save slot">
                      <input type="hidden" name="id" value={sl.id} />
                      <SlotFields slot={sl} />
                    </Form>
                  </details>
                </div>
                <div className="btns">
                  <Form action={toggleSlotAction}>
                    <input type="hidden" name="id" value={sl.id} />
                    <input type="hidden" name="active" value={String(!sl.active)} />
                    <button className="btn ghost">{sl.active ? 'Deactivate' : 'Activate'}</button>
                  </Form>
                </div>
              </div>
            ))}
            <div className="card">
              <h3 style={{ margin: 0, fontSize: 18 }}>Add a slot</h3>
              <Form action={saveSlotAction} submit="Add slot" reset><SlotFields /></Form>
            </div>
          </div>
        </section>

        <div className="cols">
          <section>
            <h2>Payment methods</h2>
            <div className="list">
              {methods.map((m) => (
                <div className="li" key={m.id}>
                  <span><b>{m.name}</b>{!m.active && <> <span className="pill off">Not offered</span></>}</span>
                  <Form action={togglePaymentMethodAction}>
                    <input type="hidden" name="id" value={m.id} />
                    <input type="hidden" name="active" value={String(!m.active)} />
                    <button className="btn ghost">{m.active ? 'Stop offering' : 'Offer again'}</button>
                  </Form>
                </div>
              ))}
            </div>
            <Form action={addPaymentMethodAction} submit="Add method" reset>
              <label htmlFor="method">New method</label>
              <input id="method" name="name" placeholder="Maya" required maxLength={40} />
            </Form>
          </section>

          <section>
            <h2>Business</h2>
            <Form action={saveSettingsAction} submit="Save">
              <label htmlFor="businessName">Business name</label>
              <input id="businessName" name="businessName" defaultValue={values.businessName} required maxLength={80} />
              <label className="check">
                <input type="checkbox" name="requireFullPaymentBeforePickup" defaultChecked={values.requireFullPaymentBeforePickup} />
                Require full payment before pickup
              </label>
              <p className="muted">When off, staff see a warning instead.</p>
              <label htmlFor="slaughterDaysBefore">Slaughter how many days before pickup</label>
              <input id="slaughterDaysBefore" name="slaughterDaysBefore" type="number" min="0" max="7" step="1" defaultValue={values.slaughterDaysBefore} required style={{ maxWidth: 140 }} />
              <p className="muted">The slaughterhouse board warns when an animal is not delivered by then.</p>
              <h3 style={{ margin: '18px 0 0' }}>LABOR priced by weight</h3>
              <p className="muted" style={{ marginTop: 4 }}>For products set to LABOR priced by weight (the whole pig). Typing the kilos fills in the price; staff can still change it.</p>
              <div className="grid3">
                <div><label htmlFor="laborMinimum">Minimum, ₱</label><input id="laborMinimum" name="laborMinimum" inputMode="decimal" defaultValue={pesosInput(values.laborMinimumCentavos)} required /></div>
                <div><label htmlFor="laborMinimumKilos">Up to, kg</label><input id="laborMinimumKilos" name="laborMinimumKilos" inputMode="decimal" defaultValue={values.laborMinimumKilos} required /></div>
                <div><label htmlFor="laborPerKilo">Above that, ₱ per kilo</label><input id="laborPerKilo" name="laborPerKilo" inputMode="decimal" defaultValue={pesosInput(values.laborPerKiloCentavos)} required /></div>
              </div>
            </Form>
          </section>
        </div>
      </div>
    </>
  );
}
