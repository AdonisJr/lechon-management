// How an animal moves from booking to collection. Shared by the server and the pages.

export const statusLabels = {
  awaiting_delivery: 'Awaiting delivery',
  delivered: 'Delivered to slaughterhouse',
  received: 'Received and tagged',
  slaughtered: 'Slaughtered',
  ready_for_retrieval: 'Ready to retrieve',
  retrieved: 'Retrieved',
  in_storage: 'In storage',
  preparing: 'Preparing',
  prepared: 'Prepared',
  scheduled: 'In a slot',
  cooking: 'Cooking',
  cooked: 'Not ready yet', // cooked, but put back as not ready (finishing cooking makes an animal ready for pickup)
  ready_for_pickup: 'Ready for pickup',
  collected: 'Collected',
  cancelled: 'Cancelled',
};

/** ORDER or LABOR, with the kilos when booked by weight: "LABOR · 12.5 kg". */
/** A booking line saved before its kilos or price were known: price 0 means not set yet. */
export const priceNote = (item) => (item.unitPriceCentavos ? null : item.kilos ? 'No price yet' : 'No kilos and price yet');

export const kindOf = (service, kilos) => `${service}${kilos ? ` · ${Number(kilos)} kg` : ''}`;

/** Products that skip the slaughterhouse are kept in storage, such as bellies in the freezer. */
export const routeFor = (product) => (product.needsSlaughterhouse ? 'slaughterhouse' : 'storage');

/** Our own stock starts in storage; anything the customer brings starts awaiting delivery. */
export const initialStatus = (route, service) => (route === 'storage' && service === 'ORDER' ? 'in_storage' : 'awaiting_delivery');

/** True while nothing has happened to the animal since it was booked, so it can still be removed. */
export const isUntouched = (animal, service) => animal.status === initialStatus(animal.route, service);

export function responsibility(route, service) {
  if (route === 'slaughterhouse') return service === 'ORDER' ? 'We deliver it to the slaughterhouse' : 'Customer delivers it to the slaughterhouse';
  return service === 'ORDER' ? 'From our storage' : 'Customer drops it off';
}

const later = [
  ['Prepared', ['prepared', 'scheduled']],
  ['Cooking', ['cooking']],
  ['Ready', ['cooked', 'ready_for_pickup']],
  ['Collected', ['collected']],
];
const trails = {
  slaughterhouse: [
    ['Booked', ['awaiting_delivery']],
    ['Slaughterhouse', ['delivered', 'received', 'slaughtered', 'ready_for_retrieval']],
    ['Retrieved', ['retrieved', 'preparing']],
    ...later,
  ],
  storage: [['Booked', ['awaiting_delivery']], ['In storage', ['in_storage', 'preparing']], ...later],
};

/** The milestones to draw for an animal, and which one it is at. */
export function trail(animal) {
  const steps = trails[animal.route];
  return { steps: steps.map(([label]) => label), at: steps.findIndex(([, statuses]) => statuses.includes(animal.status)) };
}

/**
 * Slaughterhouse and drop-off steps. Each moves an animal forward and stamps a time on its slaughterhouse record.
 * At the slaughterhouse there is one step: delivered, then retrieved. The tag is typed when delivering, or when
 * retrieving if it was not known yet. Steps marked `old` are no longer offered: they are kept so animals already
 * on them can still be retrieved, and so their history can be undone.
 */
export const slaughterSteps = [
  { from: 'awaiting_delivery', to: 'delivered', route: 'slaughterhouse', action: 'Mark delivered', stamp: 'deliveredAt' },
  { from: 'delivered', to: 'retrieved', route: 'slaughterhouse', action: 'Mark retrieved', stamp: 'retrievedAt' },
  { from: 'received', to: 'retrieved', route: 'slaughterhouse', action: 'Mark retrieved', stamp: 'retrievedAt' },
  { from: 'slaughtered', to: 'retrieved', route: 'slaughterhouse', action: 'Mark retrieved', stamp: 'retrievedAt' },
  { from: 'ready_for_retrieval', to: 'retrieved', route: 'slaughterhouse', action: 'Mark retrieved', stamp: 'retrievedAt' },
  { from: 'awaiting_delivery', to: 'in_storage', route: 'storage', action: 'Received from customer', stamp: null },
  { from: 'delivered', to: 'received', route: 'slaughterhouse', action: 'Record tag', stamp: 'receivedAt', old: true },
  { from: 'received', to: 'slaughtered', route: 'slaughterhouse', action: 'Mark slaughtered', stamp: 'slaughteredAt', old: true },
  { from: 'slaughtered', to: 'ready_for_retrieval', route: 'slaughterhouse', action: 'Ready to retrieve', stamp: 'readyAt', old: true },
];

/** The next step for an animal, or null when it has none here. */
export const nextStep = (animal) =>
  slaughterSteps.find((s) => !s.old && s.from === animal.status && s.route === animal.route) ?? null;

/** Statuses while an animal is at the slaughterhouse: it can no longer be removed without closing its tag. */
export const atSlaughterhouse = ['delivered', 'received', 'slaughtered', 'ready_for_retrieval'];

/** Board tabs. */
export const stages = {
  deliver: { label: 'To deliver', statuses: ['awaiting_delivery'] },
  at: { label: 'At slaughterhouse', statuses: atSlaughterhouse },
  retrieved: { label: 'Retrieved today', statuses: ['retrieved'] },
};

/** Ready to be prepared: retrieved from the slaughterhouse, or kept in our storage (such as freezer bellies). */
export const awaitingPrep = ['retrieved', 'in_storage'];

/**
 * Preparation board tabs. There is no preparing step any more: an animal waits, then is marked prepared.
 * Animals started before that change (status preparing) wait with the others.
 */
export const prepStages = {
  waiting: { label: 'Waiting', statuses: [...awaitingPrep, 'preparing'] },
  prepared: { label: 'Prepared', statuses: ['prepared'] },
};

/**
 * Where an animal can be moved ahead to by hand from its booking, skipping the steps between (each skipped step
 * is still recorded): waiting for preparation, prepared (ready to cook), or ready for pickup. [{ to, label }].
 */
export function jumpTargets(animal) {
  const s = animal.status;
  let at = null;
  if (s === 'awaiting_delivery' || atSlaughterhouse.includes(s)) at = 0;
  else if (awaitingPrep.includes(s) || s === 'preparing') at = 1;
  else if (s === 'prepared') at = 2;
  else if (s === 'cooked') at = 2.5;
  if (at === null) return [];
  return [
    [1, animal.route === 'slaughterhouse' ? 'retrieved' : 'in_storage', animal.route === 'slaughterhouse' ? 'Retrieved, waiting for preparation' : 'Received, waiting for preparation'],
    [2, 'prepared', 'Prepared, ready to cook'],
    [3, 'ready_for_pickup', s === 'cooked' ? 'Ready for pickup' : 'Ready for pickup (no cooking recorded)'],
  ].filter(([n]) => n > at).map(([, to, label]) => ({ to, label }));
}

/** What can be done next on the Preparation board. */
export function prepActions(status) {
  if (awaitingPrep.includes(status) || status === 'preparing') return [{ to: 'prepared', action: 'Mark prepared' }];
  return [];
}

/**
 * A label for whole animals by kilos: up to 30 small, under 50 medium, 50 and up large.
 * Only for animals that go to the slaughterhouse; it is a note, not a rule.
 */
export function sizeOf(route, kilos) {
  if (route !== 'slaughterhouse' || !kilos) return null;
  const kg = Number(kilos);
  return kg <= 30 ? 'Small' : kg < 50 ? 'Medium' : 'Large';
}
