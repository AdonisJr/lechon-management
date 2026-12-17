# Orders and slots

## Workflow

1. Staff create an order with a scheduled cook date and time. It starts as `pending`.
2. **Assign Slot** on the orders page puts it in a slot and starts cooking.
3. **✕** on the orders or slots page takes it out and finishes cooking.
4. Staff set the later statuses by editing the order.

## What assign and unassign change

Both use `/api/lechon_slot/assign`.

| | Assign (`POST`) | Unassign (`DELETE`) |
|---|---|---|
| `order.slotId` | Set to the slot | `null` |
| `order.status` | `cooking` | `cooked` |
| `slot.currentOrders` | Order added | Order removed |
| `slot.history` | New entry with `startCooking` | Open entry gets `endCooking` |
| `slot.status` | `occupied` if full, otherwise `available` | Same rule |

Assign is refused when the slot is not `available` or is full, or when the order already has a slot.

- **There is no undo.** Removing an order assigned by mistake marks it `cooked` and records a cooking run.
- The writes are separate, not a transaction. A failure midway can leave the order and slot disagreeing.
- Deleting an order that is cooking frees its slot and ends its history entry.
- `slot.history` is the only record of actual cooking times.

## Statuses

| Status | Set by | On the order form |
|---|---|---|
| `pending` | Default | Yes |
| `confirmed`, `preparing`, `ready`, `delivered`, `cancelled` | Staff | Yes |
| `cooking` | Assign | No |
| `cooked` | Unassign | Yes |
| `packed`, `picked_up` | Nothing in the UI | No; filter only |

No transition rules are enforced: any valid status can follow any other.
