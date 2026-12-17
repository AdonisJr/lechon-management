# Build plan: 40 tickets

Breaks the system spec into 40 tickets in 6 phases. The design is in [prototype.html](../design/prototype.html); open it in a browser.

| Phase | Tickets | Count | When it is done, staff can |
|---|---|---|---|
| 1. Foundation | LCH-01 to 08 | 8 | Log in, manage customers, set products and prices |
| 2. Bookings | LCH-09 to 14 | 6 | Take a booking with several animals and a deposit |
| 3. Slaughterhouse | LCH-15 to 18 | 4 | Follow every animal by its tag |
| 4. Preparation and cooking | LCH-19 to 25, 40 | 8 | Schedule and cook without overbooking |
| 5. Pickup and payments | LCH-26 to 30 | 5 | Release animals and settle balances |
| 6. Reports and launch | LCH-31 to 39 | 9 | Run the business on it |

**Stop using the old app after LCH-30.** Until then it keeps working alongside the new one. LCH-36 must run before the switch, so start it during phase 5.

Sizes compare tickets with each other: S is small, M is medium, L is large. There are 8 S, 29 M and 3 L.

## Decisions

| # | Question | Answer |
|---|---|---|
| D1 | Database | PostgreSQL on Neon's free plan, keeping Next.js |
| D2 | Pricing | Packages of kilos for a price, for example ₱9,000 for 20 kg. No seasons (changed December 17, 2026): when prices change at peak, an admin edits the package, and bookings keep the price they were made at. Staff can adjust a booking |
| D3 | Pork belly | Bought as meat and kept in the freezer. It skips the slaughterhouse. Other products have a "needs slaughterhouse" setting |
| D4 | Sharing a slot | Yes, any mix, including different owners. See below |
| D5 | Collecting before full payment | Allowed, with a warning to staff |

### How slot space works

Changed December 17, 2026: cooking is live, not planned ahead. A slot is **free**, **loading** (1 or more prepared animals put in, up to what it holds, default 5) or **cooking**. Once cooking starts nothing more goes in; Finish marks every animal in it cooked, keeps the start, finish and how long it took, and frees the slot. Every animal counts as 1; shares per product or size may come later.

Slots are marked Small or Large as a note only. Whole animals show a size from the booked kilos: up to 30 kg Small, 31 to 49 kg Medium, 50 kg and up Large.

### Hosting

Checked December 16, 2026.

| Service | Free plan | Watch for |
|---|---|---|
| [Neon](https://neon.com/pricing) PostgreSQL | 1 GB per project, does not expire | History goes back only 6 hours, so LCH-38 adds a daily backup. Stops for the month at 100 compute hours |
| [Supabase](https://supabase.com/pricing) PostgreSQL | 500 MB | Pauses after a week unused; no automatic backups |
| [MongoDB Atlas](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) | 0.5 GB | Pauses after 30 days unused; backups are preview only |
| [Vercel](https://vercel.com/legal/terms) Hobby | Free | Terms allow only "personal or non-commercial use". Pro is $20 a month |

## Problems found in the spec

The tickets use the fix on the right.

| Spec | Problem | Fix used |
|---|---|---|
| 10.4 | Balance adds additional charges to the booking total, but `bookings.total_amount` already appears to include them, so they would be counted twice | `total = subtotal - discount + charges`; `balance = total - paid + refunded` |
| 7.1, 11.3 | Capacity is counted in units per product, which cannot describe mixed slots | Each size has a share of the slot, in percent; the share used is saved on the assignment |
| 7.4, 17 | A pig is said to fill a resource, and bellies are limited to 3 | A small pig leaves room, and 4 regular bellies fit (D4). The "fourth belly is refused" test in section 18 applies to large bellies |
| 11.3 | `animal_type_prices` has no kilos or season | Replace with `packages` (product, service, kilos, price), edited when prices change |
| 5.1 | Freezer bellies have no ear tag, yet share slots with other owners' meat | Print our own label with the animal ID for anything without a tag |
| 4.1, 4.2 | Service type is on both the booking and the item | Store it on the item; the booking shows ORDER, LABOR or Mixed |
| 4.1 | Deposit is a booking field, and also a payment | Store it only as a payment |
| 5.2, 6.1, 8.1, 9.1 | Status lists overlap, and status is stored in several tables | One status on `animals`; other tables hold times and staff |
| 5.5 | Tags can be reused once "closed", but nothing records closing | Add `tag_closed_at`; a tag is unique per slaughterhouse while it is empty |
| 4.4 | Cancelling is per booking only, though items move independently | Allow cancelling one animal; completion ignores cancelled ones |
| 9.1, 19 | Customer notification is a pickup step, but SMS is a future feature | Version 1 records that staff called or messaged |

### Animal statuses

`awaiting_delivery` → `delivered` → `received` → `slaughtered` → `ready_for_retrieval` → `retrieved` → `preparing` → `prepared` → `scheduled` → `cooking` → `cooked` → `ready_for_pickup` → `collected`

Products that skip the slaughterhouse start at `in_storage` and go straight to `preparing`. If a LABOR customer brings one, it starts at `awaiting_delivery`, then `in_storage`.

`cancelled` can be reached from any status before `collected`. "Awaiting preparation" is shown for `retrieved`, and "waiting" for `scheduled` once its start time has passed.

## Phase 1: Foundation

**Done December 17, 2026**, except the deployment parts of LCH-01, which wait for LCH-38. Starting cooking times for each product are guesses for an admin to correct.

| Ticket | Work | Size | Needs | Done when |
|---|---|---|---|---|
| LCH-01 | Database, migrations, seed data, peso and Manila-time helpers | M | D1 | A new machine can be set up with one command; money is stored exactly, times with a timezone |
| LCH-02 | Login and sessions; no public sign-up | M | 01 | Only active users get in; sessions expire; logging out ends the session |
| LCH-03 | Admin and Staff roles, user management | M | 02 | The server refuses staff on admin actions; admins can deactivate users |
| LCH-04 | App shell and shared components from the prototype | M | 01 | All 12 menu items; works on a phone |
| LCH-05 | Activity log and soft delete | S | 02 | Changes save who, when, old and new values |
| LCH-06 | Customers | M | 03, 04 | Add, edit, search by name or phone; warns about a duplicate phone |
| LCH-07 | Products, kilo packages, cooking duration | M | 03, 04 | Products and packages can be edited, activated and deactivated; inactive ones cannot be booked; a price change leaves existing bookings alone |
| LCH-08 | Settings: payment methods and business rules | S | 03, 04 | Admins can change them; changes are logged |

## Phase 2: Bookings

| Ticket | Work | Size | Needs | Done when |
|---|---|---|---|---|
| LCH-09 | Create a booking with several items | L | 06, 07 | 3 bellies create 3 animals; package kilos and price are copied onto the item and can be adjusted; all saved or nothing |
| LCH-10 | Booking page with a trail for each animal | M | 09 | Answers all 16 questions in section 20 that have data so far |
| LCH-11 | Edit and cancel | M | 09 | Cannot remove an animal already at the slaughterhouse; cancelled bookings stay visible |
| LCH-12 | Booking list, search, filters, customer history | M | 09 | All filters in 4.3 work together |
| LCH-13 | Payment records and balance; take a deposit | M | 08, 09 | Balance is always calculated, never typed; payment status is separate from booking status |
| LCH-14 | Printable booking receipt | S | 10, 13 | Prints cleanly with items, deposit and balance |

**Done December 17, 2026.** Booking numbers are `LCH-YYYY-NNNN`, animal codes `A-0001`. Pages are built for phones and tablets first. Not yet: voiding a payment and refunds (LCH-29), a set slaughterhouse date (Phase 3). Migration `0001_bookings` must be applied to Neon with `npm run db:migrate` before the live app can take bookings.

## Phase 3: Slaughterhouse

| Ticket | Work | Size | Needs | Done when |
|---|---|---|---|---|
| LCH-15 | Animal status rules and history | M | 09 | Freezer products skip the slaughterhouse; other steps cannot be skipped; every change is recorded with who, when and remarks |
| LCH-16 | Slaughterhouses | S | 03, 04 | Add, edit, deactivate |
| LCH-17 | Tracking board, delivery to retrieval | M | 15, 16 | ORDER shows we deliver, LABOR shows the customer delivers; usable on a phone |
| LCH-18 | Record tags and block duplicates | M | 17 | An active tag is refused and shows whose it is; a closed tag can be reused |

**Done December 17, 2026.** Decisions: any number of slaughterhouses (picked automatically when only one is active); a tag closes when the meat is retrieved or the booking is cancelled; a tag typed at delivery also records the animal as received; animals are due at the slaughterhouse a set number of days before pickup (Settings, default 1); several animals at the same step can be moved together; the last step can be undone, and the undo is recorded. Cancelling a booking with animals at the slaughterhouse asks to confirm. Staff have `slaughterhouse.manage`. Migration `0004_slaughterhouse` must be applied with `npm run db:migrate`.

## Phase 4: Preparation and cooking

| Ticket | Work | Size | Needs | Done when |
|---|---|---|---|---|
| LCH-19 | Preparation queue | M | 15 | Start and finish save staff, time and notes |
| LCH-20 | Cooking slots and size shares | M | 07 | Admins can add slots and change how much space each size takes |
| LCH-21 | Capacity check | L | 19, 20 | Any mix is allowed up to 100% at every moment; two people saving at once cannot overbook |
| LCH-22 | Day schedule and assigning animals | L | 21 | Shows whether it fits before saving; every owner in a slot is named; only prepared animals can be assigned |
| LCH-23 | Week view and free times | M | 22 | Full and free times are clear at a glance |
| LCH-24 | Move or remove a schedule, change its duration | M | 22 | Runs the same capacity check; only authorized users change duration |
| LCH-25 | Cooking now: start, finish, mark ready | M | 22 | Saves actual times and staff; each animal is matched by tag or label; payment status does not matter |
| LCH-40 | Freezer stock and labels (optional) | S | 09, 19 | Shows bellies in stock and promised to bookings; prints a label for each |

**Changed December 17, 2026: the plan-ahead schedule (LCH-21 to 24) was dropped** after review: staff cook what is prepared, in whatever slot is free. **LCH-20 and LCH-25 done:** slots in Settings (name, size note, holds at once); the Cooking page lists prepared animals to put in a free or loading slot, shows each slot free, loading or cooking with a live timer and the usual cooking time, and saves who started and finished, when, how long, and notes. Taking an animal out is allowed until cooking starts; a wrong start can be undone; a start or finish can be given an earlier time today. History per slot, on the Cooking page and on each booking. Cancelling a booking takes its animals out of slots. Staff have `cooking.manage`. Migrations `0006` to `0009` must be applied with `npm run db:migrate` (0006 to 0008 add and then remove the dropped schedule table).

**Added December 18, 2026:** one animal can be marked done before the others (the slot frees when the last is done), and an animal can be moved to another slot, waiting or cooking, keeping its cooking time. Both show in the slot history, on the Cooking page and on the booking. Migrations `0010` and `0011` (per-animal times, filled in for existing runs). Also on the Cooking page: cooked animals wait under **Preparing for pickup** (the `cooked` status, relabelled) to be checked, then **Ready for pickup** (with "Not ready yet" to undo), or **Cook again** in any slot with room if they need more time; every round shows in the history and on the booking.

**LCH-19 done December 17, 2026.** Decisions: the board has three tabs (Waiting, Preparing, Prepared); animals wait once retrieved or in storage. Start saves who prepares it (the person recording it unless they pick another active account), the time and a note; Finish saves the time and a note. "Mark prepared" records start and finish together, and undoing it goes straight back to waiting. Thawing frozen bellies counts as preparing. Cards are ordered and flagged by cook-by time (pickup minus the product's cooking time). Several animals can be started or finished together. Staff have `preparation.manage`. Migration `0005_preparation` must be applied with `npm run db:migrate`.

## Phase 5: Pickup and payments

| Ticket | Work | Size | Needs | Done when |
|---|---|---|---|---|
| LCH-26 | Pickup queue and release | M | 13, 25 | Each animal is released separately; booking becomes Partially completed, then Completed |
| LCH-27 | Payments page and history | M | 13 | Several payments per booking; filter by date and method |
| LCH-28 | Extra charges and discounts | S | 13 | Balance updates; each has a reason |
| LCH-29 | Refunds and voids | M | 27 | Nothing is deleted; a refund cannot exceed the payment |
| LCH-30 | Payment receipts | S | 27 | Prints payment and remaining balance |

**LCH-26 done December 18, 2026.** The Pickup page lists bookings with animals ready to release, bookings due today or late that are not ready yet, and animals collected today. Ready animals are ticked and released together or one by one, with who collected them (optional) and a note; the booking becomes Partially completed, then Completed. Releasing while money is owed asks to confirm and notes the amount in the history (D5). A release can be undone, which reopens the booking. Staff record that the customer was told (called, texted, messaged or in person), shown on the card and the booking. Today shows ready, late and collected counts. Staff have `pickup.manage`. Migration `0012_pickup` must be applied with `npm run db:migrate`.

**LCH-27 done December 18, 2026.** The Payments page lists every payment for a period (Today, Yesterday, Last 7 days, This month, or any dates), grouped by day with day subtotals, and filtered by method, kind (deposit or payment) and a search on booking number, customer or reference. Totals per method count every match and leave out voided payments, which stay listed and marked. Each payment links to its booking. The list shows the latest 300. Payments can also be taken on the pickup card. Staff have it through `payments.record`. No migration.

## Phase 6: Reports and launch

| Ticket | Work | Size | Needs | Done when |
|---|---|---|---|---|
| LCH-31 | Dashboard with live figures | M | 26, 27 | Every figure in 3.1, each linking to its list |
| LCH-32 | Booking, ORDER vs LABOR and animal reports | M | 12 | Date filters and CSV download |
| LCH-33 | Slaughterhouse, preparation, cooking, capacity and pickup reports | M | 26, 32 | Totals match the boards |
| LCH-34 | Payment, outstanding balance and sales reports | M | 29, 32 | Sales and cash collected are shown separately |
| LCH-35 | Activity log page | S | 05 | Filter by user, module and date |
| LCH-36 | Move existing data, retire old screens | M | 26, 27 | Customer, order and payment counts match; unclear records are listed for review |
| LCH-37 | Automated tests for all scenarios in section 18 | M | 26 | All 14 pass on every change |
| LCH-38 | Security check, backups, production deployment | M | 37 | A daily backup runs outside Neon and one has been restored successfully; hosting terms allow business use |
| LCH-39 | Staff guide and training | M | 26 | Staff complete one booking from start to finish unaided |

Each ticket also includes its own tests and server-side permission checks. LCH-37 covers full journeys across tickets.

## Not included

Everything in section 19, such as SMS, QR codes, online booking, full inventory and multiple branches. Multiple slaughterhouses are already supported by LCH-16.
