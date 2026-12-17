# Lechon Management System

Admin app for a lechon (roast) business. Two systems live side by side until LCH-36 retires the old one:

| | New system (`/app`, also at `/` and `/login`) | Old system (`/admin`, `/api`) |
|---|---|---|
| Data | PostgreSQL on Neon, Drizzle ORM | MongoDB, Mongoose |
| Code | `src/server/`, `src/lib/`, `src/app/app/` | `src/app/api/`, `src/app/models/`, `src/app/admin/` |
| State | Being built, ticket by ticket | Login removed, so no one can sign in; code and data stay until LCH-36 moves the data |

Next.js 16 App Router, React 19, plain JavaScript (no TypeScript). `package.json` has `"type": "module"`.

## Commands

- `npm test`: business rules on in-memory PostgreSQL (`tests/`)
- `npm run build`: compiles both systems
- `npm run db:generate`: write a migration after changing `src/server/db/schema.js`; never edit a generated one
- `npm run db:migrate`: apply migrations and starting data to `DATABASE_URL`
- `npm run db:admin -- "Name" email`: create an admin; prints a one-time password
- `npm run db:reset`: delete test data (customers, bookings, payments and what follows them), keeping accounts and setup; asks to type `reset`. Never run it against Neon for the user
- `npm run db:local`: local PostgreSQL for development, see `docs/wiki/development.md`

`.env.local` holds `DATABASE_URL` (the live Neon database), `MONGODB_URI` and `JWT_SECRET`. Never print their values. Test against `npm run db:local` or `tests/`, never Neon: it holds real data.

## New system

- **Services** (`src/server/services/`) hold every rule and take `db` as their first argument, so tests can pass an in-memory database. Writes run in a transaction and call `audit()` in the same transaction.
- **Actions** (`src/app/app/actions.js`) wrap each service call in `run(permission, ...)`, which checks the session and permission and turns errors into form messages. Throw `UserError` for anything the person can fix.
- **Forms** parse input with `read(fd, 'schema')` from `src/server/forms.js`, and use the `Form` component. A field missing from the form reads as blank.
- `src/server/` and `src/lib/` import each other with relative paths ending in `.js`, not `@/`, so `npm test` can load them in plain Node.
- **Pages** call `requirePage(permission)` first. The shell layout does not protect them on its own.
- **Permissions** are in `src/lib/permissions.js`; admins have all of them.
- Money is integer centavos (`src/lib/money.js`). Calendar days are `YYYY-MM-DD` in Manila (`src/lib/manila.js`); never use `toISOString()` for a day.
- Unbuilt modules are listed in `src/app/app/menu.js` with their ticket. Set `ready: true` when one ships.
- Styles are in `src/app/app/house.css` ("Ember": cream, white cards, orange-to-red gradient), scoped to `.house`. Icons are drawn in `src/app/app/Icon.js`; menu items name theirs in `menu.js`. Staff use phones and tablets: check new pages at 390, 768 and 1024 px wide.

## Old system gotchas

- Unassigning an order from a slot means cooking finished; it is not an undo.
- `findByIdAndUpdate` skips validation without `runValidators: true`.
- Page guards are client-side only; each API route checks the JWT itself.

## More

- Branches: work on `adonis`, then `/pr-to-develop` opens a pull request into `develop`; Adonis merges by hand. `master` is production.
- Versions: `src/lib/changelog.js` lists releases, newest first, and its first entry is the app version (shown in the menu, with a What's new page). `package.json` must match; `/pr-to-develop` raises it on each pull request: a feature raises MINOR (1.0.0 → 1.1.0), a fix raises PATCH (1.0.0 → 1.0.1). On a push to `master`, `.github/workflows/release.yml` tags a new version and publishes a GitHub release with its notes. Never tag by hand.
- Build plan and decisions: [docs/plan/tickets.md](docs/plan/tickets.md). Mark tickets done there.
- Wiki: [docs/wiki/README.md](docs/wiki/README.md). Known issues in the old system: [known-issues.md](docs/wiki/known-issues.md).
