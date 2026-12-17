# Development

The new system (`/app`) uses PostgreSQL. The old one (`/admin`) uses MongoDB until it is retired.

## Setup

1. `npm install`
2. `.env.local` in the project root:

   | Variable | For | Notes |
   |---|---|---|
   | `DATABASE_URL` | New system | The Neon connection string. Live data: don't test against it |
   | `DATABASE_POOL_MAX` | New system | Optional, default 5. Use 1 with the local database |
   | `MONGODB_URI` | Old system | |
   | `JWT_SECRET` | Old system | Without it, tokens are signed with a public placeholder |

3. `npm run db:migrate` creates the tables, payment methods and starting products.
4. `npm run db:admin -- "Your Name" you@example.com` prints a one-time password.
5. `npm run dev`, then open http://localhost:3000/app

## Local database

To work without touching Neon:

1. `npm run db:local` in its own terminal. Data is kept in `.data/`; delete that folder to start over.
2. In a second terminal, point the app at it for that session (PowerShell):
   ```powershell
   $env:DATABASE_URL="postgres://postgres@127.0.0.1:5433/postgres"; $env:DATABASE_POOL_MAX="1"
   npm run db:migrate; npm run dev
   ```
   Values set in the terminal win over `.env.local`.

## Clearing test data

`npm run db:reset` deletes customers, bookings, animals and their history, payments, slaughterhouse, preparation and cooking records, pickup notices and the activity log from the database in `DATABASE_URL`. User accounts, products, packages, payment methods, settings, slaughterhouses and cooking slots stay. Booking numbers and animal codes start again from 0001.

`npm run db:reset -- --setup` also puts products, packages, payment methods, settings, slaughterhouses and cooking slots back to the starting ones.

It lists what it will delete and asks you to type `reset`; anything else stops it. It cannot be undone, and Neon keeps only 6 hours of history. Without terminal overrides it uses `.env.local`, which is Neon.

## Checks

- `npm test` runs the business rules against an in-memory PostgreSQL, including every rule in the build plan's "done when" column for finished tickets.
- `npm run build` compiles both systems.

## Changing the database

1. Edit `src/server/db/schema.js`.
2. `npm run db:generate` writes a new file in `drizzle/`. Commit it.
3. `npm run db:migrate` applies it. Run it against Neon before deploying code that needs it.

## Old-system scripts

| File | Purpose |
|---|---|
| `drop-index.mjs` | One-off migration for the old MongoDB. **Changes the database.** Run with `node --env-file=.env.local drop-index.mjs` |
| `test-api.js` | Calls the old orders API with a fake token; only shows that the server responds |

## Deployment

On Vercel (`vercel.json`). Set `DATABASE_URL`, `MONGODB_URI` and `JWT_SECRET` in the project settings, and run `npm run db:migrate` before deploying a change that adds a migration. Vercel's free plan is for non-commercial use only; see the hosting table in the build plan.
