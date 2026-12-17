# Known issues

Found by code review on 2026-12-16. Remove an entry when it is fixed; numbers are not reused, so gaps are fixed issues.

These issues are in the old system (`/admin`). The new system (`/app`) replaces it.

**Data cleanup still needed:** users created from the dashboard before the password fix have plain-text passwords in the database and cannot log in. Delete and recreate them.

## Security

| # | Issue | Where | Fix |
|---|---|---|---|
| S4 | If `JWT_SECRET` is missing, a public placeholder signs tokens | Every route using JWT | Fail when it is missing |
| S5 | Tokens already issued never expire (login removed, so no new ones) | old JWTs | Retire the old system (LCH-36) |
| S6 | Orders and slots have no role check, so any account holding an old token can read, change and delete them through the API | `api/orders`, `api/lechon_slot` | Check the role |

## Bugs

| # | Issue | Where | Fix |
|---|---|---|---|
| B2 | Actual cooking times are not saved on orders; `cooking_date` and `cooked_date` are not in the schema | `models/Order.js` | Add the fields |
| B3 | Deleting a slot leaves its orders pointing to it, and unassigning them returns a 500 | `api/lechon_slot/[id]/route.js` DELETE | Block the delete while orders are cooking |
| B5 | An invalid token returns 500 instead of 401, so the browser does not go to login when an API call fails this way | Every protected route | Return 401 for JWT errors |
| B6 | The live cooking timer never appears: a populated order object is compared with an ID string | slots page, `getLatestHistory` | Compare `h.orderId?._id` |
| B7 | Kilos always shows `--` on slots; the code reads `kilos` instead of `numberKilos` | `api/lechon_slot/route.js`, slots page | Rename |
| B8 | A text search also returns every order with no kilos, because the undefined condition is sent as null | `api/orders/route.js` | Add the kilos condition only for numbers |
| B9 | Clear Filters reloads with the old filters. On slots it also sets the wrong filter keys | orders and slots pages, `clearFilters` | Pass the new filters to the fetch |
| B10 | Filtering by cook time finds nothing in practice: it compares against `dateCooked`, which is always midnight UTC | `api/orders/route.js` | Match the `timeCooked` string |
| B12 | Slot routes populate `Order` without importing it, which can fail on a cold serverless start | `api/lechon_slot/route.js` and `[id]/route.js` | Import the model |
| B13 | On slots holding several orders, ✕ only removes the first | slots page | One button per order |
| B14 | `updatedAt` never changes after creation; updates bypass the save hook | `Order`, `LechonSlot` | Use Mongoose `timestamps` |
| B15 | Two simultaneous assigns can exceed a slot's capacity | `api/lechon_slot/assign/route.js` | Check and update atomically |

## Unfinished

- Dashboard totals are hard-coded.
- The sidebar always shows "Admin User".
- The browser tab title is still "Create Next App".
- `authAPI.check()` calls `/api/auth/check`, which does not exist.
- The landing page advertises a customer portal and analytics that do not exist.
