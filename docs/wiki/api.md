# API reference

JSON in and out. All routes except login and register need `Authorization: Bearer <token>`. Errors look like `{ "error": "message" }`.

| Status | Meaning |
|---|---|
| 400 | Missing field, failed validation or duplicate |
| 401 | No token, or wrong login details |
| 403 | Admin only |
| 404 | Not found |
| 500 | Anything else, including an invalid token or malformed ID |

## Auth

| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/api/login` | `email`, `password` | `token`, `user` |
| POST | `/api/register` | `name`, `email`, `password`; always creates a `user` | `userId` |

## Orders

| Method | Path | Notes |
|---|---|---|
| GET | `/api/orders` | Returns `orders`, `pagination` |
| POST | `/api/orders` | Requires `lastName`, `typeOrder`, `type`, `dateReceived`, `timeReceived`, `dateCooked`, `timeCooked` |
| GET, PUT, DELETE | `/api/orders/:id` | PUT accepts partial updates. DELETE also frees the order's slot and closes its history entry |

List parameters:

| Parameter | Match |
|---|---|
| `search` | Name, code or kilos |
| `firstName`, `lastName`, `code` | Partial, case-insensitive |
| `numberKilos`, `typeOrder`, `type`, `status` | Exact |
| `dateReceived`, `dateCooked` | That day, `YYYY-MM-DD` |
| `timeReceived`, `timeCooked` | Needs the matching date; does not work ([known issue](known-issues.md)) |
| `page`, `limit` | Default 1 and 30 |
| `sortField`, `sortDirection` | Default `createdAt`, `asc` |

`pagination` holds `currentPage`, `itemsPerPage`, `totalItems` and `totalPages`.

## Slots

| Method | Path | Notes |
|---|---|---|
| GET | `/api/lechon_slot` | `search`, `status`, `type`, `page`, `limit`. Always oldest first; sort parameters are ignored |
| POST | `/api/lechon_slot` | Requires `name` |
| GET, PUT, DELETE | `/api/lechon_slot/:id` | |
| POST | `/api/lechon_slot/assign` | Body: `slotId`, `orderId` |
| DELETE | `/api/lechon_slot/assign?orderId=` | Finishes cooking |

See [Orders and slots](orders-and-slots.md) for the effects of assign and unassign.

## Users

| Method | Path | Notes |
|---|---|---|
| GET, POST | `/api/users` | Admin. Not paginated |
| GET | `/api/users/:id` | Any logged-in user |
| PUT | `/api/users/:id` | Admin. `password` is ignored |
| DELETE | `/api/users/:id` | Admin. You cannot delete yourself |
