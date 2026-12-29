# Data model

Models are in `src/app/models/`.

```mermaid
erDiagram
  USER ||--o{ ORDER : createdBy
  SLOT |o--o{ ORDER : "slotId / currentOrders"
  SLOT ||--o{ HISTORY : history
  ORDER ||--o{ HISTORY : orderId
```

The order-slot link is stored on both sides (`order.slotId` and `slot.currentOrders`), so both must change together.

## Order

| Field | Type | Rules |
|---|---|---|
| `code` | String | Optional, uppercased, not unique |
| `firstName` | String | Optional, max 50 |
| `lastName` | String | Required, max 50 |
| `typeOrder` | Enum | `order`, `labor` |
| `type` | Enum | `whole_pig`, `chicken`, `pig_belly`, `whole_cow` |
| `numberKilos` | Number | Optional, max 100 |
| `price`, `downPayment` | Number | Min 0; displayed in PHP |
| `isPaid` | Boolean | Default `false` |
| `dateReceived`, `timeReceived` | Date, `HH:MM` | Required; the UI fills them in on creation |
| `dateCooked`, `timeCooked` | Date, `HH:MM` | Required; the **scheduled** cook time |
| `specialInstructions` | String | Max 500 |
| `status` | Enum | See [Orders and slots](orders-and-slots.md#statuses) |
| `slotId` | LechonSlot | `null` when not in a slot |
| `createdBy` | User | Required; taken from the token |

Dates are stored as midnight UTC, with the time of day in a separate string.

Virtuals: `fullName`, `formattedDateReceived`, `formattedDateCooked`.

## LechonSlot

| Field | Type | Rules |
|---|---|---|
| `name` | String | Required, unique, max 50 |
| `status` | Enum | `available`, `occupied`, `maintenance`, `out_of_order` |
| `capacity` | Number | Default 1, min 1 |
| `type` | Enum | The order types plus `multi_purpose` (default) |
| `currentOrders` | Order[] | Orders cooking now |
| `history` | Array | `{ orderId, startCooking, endCooking }`; `endCooking` is `null` while cooking |
| `notes` | String | Max 200 |
| `cooking_date`, `cooked_date` | Date | Unused |

Virtuals: `canAcceptOrders` (available and below capacity) and `availableCapacity`.

A slot's `type` is informational: assignment does not check it against the order.

## User

| Field | Type | Rules |
|---|---|---|
| `name` | String | Required, max 50 |
| `email` | String | Required, unique, lowercased |
| `password` | String | bcrypt hash, left out of queries by default. The model does not hash it; the route must |
| `role` | Enum | `user` (default), `admin` |

## New system: bookings (PostgreSQL)

Defined in `src/server/db/schema.js`; rules in `src/server/services/bookings.js` and `payments.js`.

- **bookings**: number `LCH-YYYY-NNNN` from `booking_counters`, customer, `booked_on` (Manila day), `pickup_at`, status `open` / `partially_completed` / `completed` / `cancelled`. Cancelled bookings keep their rows, reason and who cancelled.
- **booking_items**: one line of the booking: product, `ORDER` (our animal) or `LABOR` (the customer's), package, kilos, the package price when booked (`list_price_centavos`) and the price agreed (`unit_price_centavos`), quantity 1–50.
- **animals**: one row for each unit of an item, so 3 bellies are 3 animals with codes `A-0001`… Each has a route (`slaughterhouse` or `storage`) and its own status; `animal_status_history` records each change. Removing one sets it to `cancelled`, and only while nothing has happened to it.
- **Starting further along** (`skipAhead` in `bookings.js`, `stepAhead` in `jump.js`): on New booking an item can start Normal, Already slaughtered (waits for preparation) or Ready to cook, for walk-ins. A whole pig booked Normal with a tag is marked delivered with that tag. From the booking page, Move ahead jumps one animal to any later step (`jumpTargets` in `src/lib/animals.js`: waiting for preparation, prepared, ready for pickup); every step it skips is still written to its history, through the same services the boards use.
- **payments**: amount, method, `deposit` or `payment`, reference. A payment can be voided but not deleted. A payment can't be more than what's left to pay.

Total = price × animals not cancelled. Balance = total − payments not voided. Neither is stored.

## New system: slaughterhouse (PostgreSQL)

Rules in `src/server/services/slaughterhouse.js`; the steps are listed in `slaughterSteps` in `src/lib/animals.js`.

- **slaughterhouses**: name, address, contact number, active.
- **slaughterhouse_records**: one trip of an animal: slaughterhouse, the slaughterhouse's own tag number, who delivered (`business` for ORDER, `customer` for LABOR) and their name, and a time for each step: delivered, received (and by whom), slaughtered, ready, retrieved.
  - Undoing "delivered" sets `voided_at` instead of deleting the row.
  - A tag is unique per slaughterhouse while `tag_closed_at` is empty. It closes on retrieval or when the booking is cancelled, and then the number can be reused.
- Steps: awaiting delivery → delivered → retrieved (since v1.4.2). The tag is typed when delivering (the status is then `received`, "tagged"), or when retrieving if it was not known yet. The old steps received → slaughtered → ready for retrieval are no longer offered; animals already on them can still be retrieved, and their history can be undone. Products that skip the slaughterhouse are in storage from the start, or move from awaiting delivery straight to in storage when the customer drops theirs off.

## New system: preparation (PostgreSQL)

Rules in `src/server/services/preparation.js`; the tabs and actions are `prepStages` and `prepActions` in `src/lib/animals.js`.

- **preparation_records**: one per animal while `voided_at` is empty: who prepares it (`staff_id`), when it started and who recorded that, when it finished and who recorded that, and notes.
  - Undoing a start (or a "mark prepared") sets `voided_at`; undoing a finish clears `finished_at`.
- Statuses: retrieved or in storage → prepared (since v1.4.2), with the start and finish saved at the same time. `preparing` is no longer offered; an animal started before that waits with the others and is finished by Mark prepared. Only prepared animals are offered for cooking slots.
- Cook-by time is pickup minus the product's cooking minutes. An animal not yet prepared by then is late.

## New system: cooking (PostgreSQL)

Rules in `src/server/services/cooking.js`.

- **cooking_slots**: name (unique, any case), size (`small` or `large`, a note only), `capacity` (animals in it at once, default 5), notes, active. Listed in natural order (Slot 2 before Slot 10). A slot with animals in it cannot be deactivated.
- **cooking_runs**: one load of a slot. Loading while `started_at` is empty, cooking until `finished_at` is set, with who started and finished it and notes. At most one open run per slot. A run emptied before starting gets `voided_at`.
- **cooking_run_items**: one animal's stay in a run, with its own `started_at` and `finished_at`/`finished_by`. Taking one out before cooking starts, or cancelling its booking, sets `removed_at`. Marking one animal done early sets its `finished_at`; the others keep cooking. Moving it to another slot sets `moved_at`, `moved_by` and `moved_to_run_id`, and adds an item in the target run that keeps the original `started_at`, so the cooking time carries over. An animal is in at most one slot at a time (partial unique index).
- A run closes when its last animal leaves (done or moved): finished if it had started, voided if not.
- Moves: a waiting animal goes to a free or loading slot; a cooking one to a free slot (which starts cooking at the move) or a slot already cooking. Never into a full slot, and never a cooking animal into a slot still loading.
- Each done-early and move writes an entry in the animal's history ("Moved from Slot 2 to Slot 3 while cooking").
- Statuses: prepared → scheduled (shown "In a slot") → cooking → ready_for_pickup. Finishing (the slot, or one animal) records cooked and ready_for_pickup together, so nobody taps "ready" separately. Undo start goes back to "In a slot"; taking out goes back to prepared, or to cooked for an animal already cooked once. "Not ready yet" takes ready_for_pickup back to cooked (shown "Not ready yet"); the Cooking page lists those in their own section to mark ready again.
- **Cook again**: a cooked (or ready) animal that needs more time goes back in a slot as a new item with a fresh `started_at`. A free slot starts cooking it at once, a loading slot keeps it waiting for the start, a cooking slot takes it in now. Its earlier round stays recorded; total cooking time is the sum of its finished items (moved items are not counted, as the next item carries their start).
- The slot row is locked while it changes, so two people cannot overfill it or start it twice.

## New system: pickup (PostgreSQL)

Rules in `src/server/services/pickup.js`.

- Only `ready_for_pickup` animals are released; each becomes `collected`, with who collected it and any note in the history remark. The booking status follows its animals (`progress()` in `src/lib/bookings.js`): `partially_completed` once one is collected, `completed` when all active ones are.
- Releasing with a balance owed needs a confirm (`force`) and notes the amount owed. Undoing a release puts the animal back to `ready_for_pickup` and recomputes the booking status.
- **pickup_notices**: booking, method (`call`, `text`, `chat`, `in_person`), note, who and when. Records that staff told the customer the order is ready.
- **pickup_photos**: an optional photo of whoever collected, taken at release or added later for animals already collected. Booking, the animal ids it covers, the JPEG (`bytea`), its size, who and when. The phone shrinks each photo to at most 800 px (about 50–80 KB) before sending; the server keeps only real JPEGs up to 400 KB. Lists never select the image: only `/app/photos/[id]` serves it, to signed-in staff with pickup or bookings access. Removing a photo deletes the image and keeps who removed it and when.
- The queue holds open and partially completed bookings due today or earlier, or with any animal cooked or ready, plus animals collected today.
