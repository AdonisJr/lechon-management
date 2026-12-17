---
name: add-dashboard-page
description: Conventions for adding or changing admin dashboard screens in this repo. Use when creating a page under src/app/admin/dashboard, or changing its tables, filters, forms, modals or sidebar links.
---

# Add or change a dashboard page

Use `src/app/admin/dashboard/users/page.js` as the model for a simple page, and `orders/page.js` for filters, sorting and pagination.

## Structure

- Start with `'use client'`.
- On mount, call `requireAuth(router, 'admin')`, and load data only if it returns a result.
- Call the API through `@/app/utils/apiServices`, never `fetch` or axios directly.
- Keep the shared shell: `<Sidebar isOpen onToggle />`, the mobile ☰ button, and `max-w-7xl mx-auto` content.
- Add a link in `src/app/components/Sidebar.js`.
- Show API errors with `error.response?.data?.error || 'fallback'`, and confirm before deleting.

## Formatting

- Dates and times: helpers in `@/app/utils/dateUtils`
- Money: `Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })`
- Enum values: `value.replaceAll('_', ' ')`
- Tables must work on phones: wrap them in `overflow-x-auto`

## Traps

- **Stale state:** calling `setFilters(x)` then `fetchOrders()` fetches with the old filters. Pass the new values to the fetch.
- **Today's date:** `new Date().toISOString()` is UTC, so it gives yesterday before 8am in the Philippines. Use `getLocalDateString()` from `dateUtils`.
- **Missing references:** a populated order or slot can be null if it was deleted. Use `order?.status`.
- **Populated IDs:** compare `item.orderId?._id` with the ID, not `item.orderId`.
- **Enums:** form options must include every status an order can already have, or the form shows one value and submits another.

## Finish

Run `npm run build`, check the page at desktop and phone widths, and update the page list in `docs/wiki/architecture.md`.
