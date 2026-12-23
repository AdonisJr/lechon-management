// Tracing what happened to a booking and its animals: when, where and by whom, oldest first.
// Pure functions shared by the booking page, the cooking page and the tests.

import { formatDuration } from './manila.js';
import { formatPesos } from './money.js';

const ms = (at) => (at ? new Date(at).getTime() : null);

/**
 * One animal's cooking, slot by slot, from the rows of runsFor (oldest first): each step has the slot, the round
 * (2 when cooked again), the slot it was moved from, when it went in, started, finished or was moved on, and by whom.
 * state is waiting (in a slot not started), cooking, moved (left for another slot) or done.
 */
export function cookingSteps(stints) {
  const steps = [];
  let round = 0;
  for (const s of stints) {
    const { item } = s;
    const before = stints.find((o) => o.item.movedToRunId === item.runId && o.item.id < item.id);
    if (!before) round += 1; // a move continues the same round; anything else is a new one
    steps.push({
      id: item.id,
      slot: s.slotName,
      round,
      fromSlot: before?.slotName ?? null,
      addedAt: item.createdAt,
      inAt: before ? before.item.movedAt : item.startedAt, // when it began cooking in this slot
      startedAt: item.startedAt, // when this round began, kept across moves
      // who started the slot, when this animal started with it (one added to a slot already cooking started later)
      startedByName: s.run && ms(s.run.startedAt) === ms(item.startedAt) ? s.startedByName ?? null : null,
      finishedAt: item.finishedAt,
      finishedByName: s.finishedByName ?? null,
      movedAt: item.movedAt,
      movedTo: s.movedTo ?? null,
      movedByName: s.movedByName ?? null,
      state: item.finishedAt ? 'done' : item.movedAt ? 'moved' : item.startedAt ? 'cooking' : 'waiting',
    });
  }
  return steps;
}

/**
 * Everything that happened to a booking, oldest first, from getBooking's result: booked, payments, customer told,
 * the slaughterhouse, preparing, each cooking round and move, ready, collected (with the photos of who collected)
 * and cancelled. Events of several animals at the same minute by the same person are joined into one.
 */
export function bookingTimeline(b) {
  const events = [];
  const add = (at, kind, title, extra = {}) => { if (at) events.push({ at: new Date(at), kind, title, detail: null, by: null, codes: [], animalIds: [], photos: [], ...extra }); };
  const of = (a) => ({ codes: [a.code], animalIds: [a.id] });

  add(b.createdAt, 'booked', 'Booked', { by: b.createdByName });
  for (const p of b.payments) {
    add(p.paidAt, 'payment', `${p.kind === 'deposit' ? 'Deposit' : 'Payment'} ${formatPesos(p.amountCentavos)}`, {
      detail: [p.method, p.reference].filter(Boolean).join(' · ') || null, by: p.receivedByName, voided: Boolean(p.voidedAt),
    });
  }
  for (const n of b.notices) add(n.createdAt, 'notice', `Customer told: ${n.label.toLowerCase()}`, { detail: n.notes, by: n.by });
  for (const c of b.charges ?? []) {
    add(c.createdAt, 'charge', `Extra charge ${formatPesos(c.amountCentavos)}`, { detail: c.label, by: c.by });
    add(c.removedAt, 'charge', `Extra charge removed`, { detail: c.label });
  }

  for (const a of b.animals) {
    if (a.trip) {
      const t = a.trip;
      add(t.deliveredAt, 'slaughterhouse', `Delivered to ${t.slaughterhouse}`, { ...of(a), detail: t.deliveredByName ? `Brought by ${t.deliveredByName}` : null });
      add(t.receivedAt, 'slaughterhouse', 'Received at the slaughterhouse', { ...of(a), detail: t.tagNumber ? `Tag ${t.tagNumber}` : null });
      add(t.slaughteredAt, 'slaughterhouse', 'Slaughtered', of(a));
      add(t.readyAt, 'slaughterhouse', 'Ready to retrieve', of(a));
      add(t.retrievedAt, 'slaughterhouse', 'Retrieved from the slaughterhouse', of(a));
    }
    if (a.prep) {
      add(a.prep.startedAt, 'prep', 'Preparing started', { ...of(a), by: a.prep.staffName });
      add(a.prep.finishedAt, 'prep', 'Prepared', { ...of(a), by: a.prep.finishedByName ?? a.prep.staffName, detail: a.prep.notes });
    }
    for (const s of cookingSteps(a.cooking)) {
      const again = s.round > 1 ? ' again' : '';
      if (!s.fromSlot && (!s.startedAt || ms(s.startedAt) - ms(s.addedAt) > 60_000)) add(s.addedAt, 'cooking', `Put in ${s.slot}${again ? ' to cook again' : ''}`, of(a));
      if (!s.fromSlot && s.startedAt) add(s.startedAt, 'cooking', `Cooking${again} in ${s.slot}`, { ...of(a), by: s.startedByName });
      if (s.movedAt) add(s.movedAt, 'cooking', `Moved from ${s.slot} to ${s.movedTo}`, { ...of(a), by: s.movedByName });
      if (s.finishedAt) {
        add(s.finishedAt, 'cooking', `Cooked in ${s.slot}`, { ...of(a), by: s.finishedByName, detail: `${roundLabel(s)}${took(s.finishedAt - s.startedAt)}` });
      }
    }
    for (const h of a.history) {
      const undo = h.remarks?.startsWith('Undo');
      if (h.toStatus === 'ready_for_pickup') add(h.createdAt, undo ? 'undo' : 'ready', undo ? 'Release undone' : 'Ready for pickup', { ...of(a), by: h.by });
      else if (h.toStatus === 'cooked' && undo) add(h.createdAt, 'undo', 'Not ready yet', { ...of(a), by: h.by });
      else if (h.toStatus === 'collected') add(h.createdAt, 'collected', 'Collected', { ...of(a), by: h.by, detail: h.remarks && h.remarks !== 'Collected' ? h.remarks : null });
      else if (h.toStatus === 'cancelled') add(h.createdAt, 'cancelled', 'Removed from the booking', { ...of(a), by: h.by, detail: h.remarks });
    }
  }
  if (b.status === 'cancelled') add(b.cancelledAt, 'cancelled', 'Booking cancelled', { detail: b.cancelReason });

  // Join the same event for several animals (released together, a slot started) into one line.
  events.sort((x, y) => x.at - y.at);
  const joined = [];
  for (const e of events) {
    const same = e.codes.length && joined.find((j) => j.kind === e.kind && j.title === e.title && j.detail === e.detail
      && j.by === e.by && j.codes.length && Math.abs(j.at - e.at) < 60_000);
    if (same) { same.codes.push(...e.codes); same.animalIds.push(...e.animalIds); } else joined.push(e);
  }

  // A photo of who collected goes with its release when taken then (or soon after); otherwise it is its own line.
  for (const p of b.photos ?? []) {
    const release = joined.filter((e) => e.kind === 'collected' && e.animalIds.some((id) => p.animalIds.includes(id))
      && ms(p.createdAt) - e.at >= -60_000 && ms(p.createdAt) - e.at <= 5 * 60_000).at(-1);
    if (release) release.photos.push(p);
    else {
      const codes = b.animals.filter((a) => p.animalIds.includes(a.id)).map((a) => a.code);
      joined.push({ at: new Date(p.createdAt), kind: 'photo', title: 'Photo of who collected', detail: null, by: p.by, codes, animalIds: p.animalIds, photos: [p] });
    }
  }
  return joined.sort((x, y) => x.at - y.at);
}

const roundLabel = (s) => (s.round > 1 ? `Round ${s.round}, ` : '');
const took = (duration) => `cooked ${formatDuration(duration)}`;
