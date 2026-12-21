import { notFound } from 'next/navigation';
import { requirePage } from '@/server/session';
import { menu } from '../../menu';

export default async function Planned({ params }) {
  const { module } = await params;
  const item = menu.find((i) => !i.ready && i.href === `/app/${module}`);
  await requirePage(item?.permission);
  if (!item) notFound();
  return (
    <>
      <div className="head"><h1>{item.label}</h1></div>
      <div className="body"><p>Not built yet. It comes in {item.ticket} of the build plan.</p></div>
    </>
  );
}
