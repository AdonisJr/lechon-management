---
name: order-slot-flow
description: Rules for the lechon cooking workflow in this repo. Use when changing order statuses, slot assignment or unassignment, slot capacity, cooking times or history, or deleting orders and slots.
---

# Change the order and slot workflow

Read `docs/wiki/orders-and-slots.md` first, and check `docs/wiki/known-issues.md` for B2, B3 and B15, which affect this code.

## What must stay true

1. `order.slotId` is set exactly when the order is in that slot's `currentOrders`.
2. An order is in at most one slot.
3. `currentOrders.length` never exceeds `capacity`.
4. Each order in `currentOrders` has one `history` entry with `endCooking: null`; no other entry is open.
5. A working slot is `occupied` when full, otherwise `available`. Do not overwrite `maintenance` or `out_of_order`.

Any code that deletes, cancels or moves an order, or deletes a slot, must keep these true. Currently `src/app/api/lechon_slot/assign/route.js` and the DELETE handler in `src/app/api/orders/[id]/route.js` do this.

## Keep in mind

- Unassign means cooking finished. Build "undo" or "move" as a separate action instead of changing that.
- `dateCooked`/`timeCooked` are the schedule. Never overwrite them with actual times.
- For capacity, put the check in the update's filter so it is atomic. If using a transaction, confirm the database is a replica set (Atlas is).

## Changing a status

Update all of these:

- the enum in `src/app/models/Order.js`
- the filter select, form select and badge colors in `src/app/admin/dashboard/orders/page.js`
- the `assign` route, if the status is set automatically
- the table in `docs/wiki/orders-and-slots.md`

Removing or renaming a status also needs a migration of existing orders. Ask before running one.

## Check

Run `npm run build`. Then, on a database that is safe to change: assign, fill a slot to capacity, try one more, unassign, and edit the cooked order. Confirm both sides agree after each step.
