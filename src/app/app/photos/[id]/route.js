import { can } from '@/lib/permissions';
import { getDb } from '@/server/db/client';
import { currentUser } from '@/server/session';
import { photoImage } from '@/server/services/pickup';

// A pickup photo, for signed-in staff who handle pickups, bookings or payments. Never cached by shared caches.
export async function GET(request, { params }) {
  const user = await currentUser();
  if (!user) return new Response('Log in to see this photo.', { status: 401 });
  if (!['pickup.manage', 'bookings.manage', 'payments.record'].some((p) => can(user, p))) return new Response('Not allowed.', { status: 403 });
  const id = Number((await params).id);
  const image = Number.isInteger(id) && id > 0 ? await photoImage(getDb(), id) : null;
  if (!image) return new Response('That photo is not here.', { status: 404 });
  return new Response(image, {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' },
  });
}
