// An optional pickup time window used by every list: "6 PM onwards" (after only), "until 8 PM" (before only) or
// "6 PM to 8 PM" (both). Times are HH:MM in Manila, both ends included. A window that ends before it starts runs past
// midnight, so 22:00 to 02:00 means late night into early morning.

import { isTime, manilaTime } from './manila.js';

/** The window from the address: { after, before }, each HH:MM or ''. `pick` reads one search parameter. */
export function readTimeRange(pick) {
  const after = pick('after');
  const before = pick('before');
  return { after: isTime(after) ? after : '', before: isTime(before) ? before : '' };
}

/** Is this moment's Manila time of day inside the window? No window lets everything in. */
export function inTimeRange(at, { after, before } = {}) {
  if (!after && !before) return true;
  const t = manilaTime(at);
  if (after && before && after > before) return t >= after || t <= before;
  return (!after || t >= after) && (!before || t <= before);
}

/** "18:30" as "6:30 PM". */
export function clock(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** The window in words, or '' when there is none: "6:00 PM onwards", "until 8:00 PM", "6:00 PM to 8:00 PM". */
export function timeRangeLabel({ after, before } = {}) {
  if (after && before) return `${clock(after)} to ${clock(before)}`;
  if (after) return `${clock(after)} onwards`;
  if (before) return `until ${clock(before)}`;
  return '';
}
