import { manilaDay } from '@/lib/manila';
import { getDb } from '@/server/db/client';
import { listProducts } from '@/server/services/catalog';
import { getSettings, listPaymentMethods } from '@/server/services/settings';
import { listSlaughterhouses } from '@/server/services/slaughterhouse';
import { requirePage } from '@/server/session';
import NewBooking from './NewBooking';

export const metadata = { title: 'New booking' };

export default async function NewBookingPage() {
  await requirePage('bookings.manage');
  const db = getDb();
  const [products, methods, settings, houses] = await Promise.all([listProducts(db), listPaymentMethods(db), getSettings(db), listSlaughterhouses(db)]);
  const { laborMinimumCentavos, laborMinimumKilos, laborPerKiloCentavos } = settings;
  const strip = ({ createdAt, updatedAt, ...rest }) => rest;
  return (
    <>
      <div className="head"><h1>New booking</h1></div>
      <NewBooking
        products={products.filter((p) => p.active).map((p) => ({ ...strip(p), packages: p.packages.map(strip) }))}
        methods={methods.filter((m) => m.active)}
        today={manilaDay()}
        rates={{ laborMinimumCentavos, laborMinimumKilos, laborPerKiloCentavos }}
        houses={houses.filter((h) => h.active).map(({ id, name }) => ({ id, name }))}
      />
    </>
  );
}
