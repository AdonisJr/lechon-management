# Architecture

One Next.js app contains both the UI and the API.

```mermaid
flowchart LR
  P[Dashboard pages] --> C[utils/apiServices.js]
  C -->|JSON + Bearer token| R[api/**/route.js]
  R --> M[Mongoose models]
  M --> D[(MongoDB)]
```

## Pages

| Path | Purpose |
|---|---|
| `/` | Landing page |
| `/login`, `/` | The new system's sign-in and Today screens (rewrites in `next.config.mjs`); the old login and register were removed |
| `/admin/dashboard` | Overview; the figures shown are hard-coded placeholders |
| `/admin/dashboard/orders` | Manage orders, assign slots |
| `/admin/dashboard/slots` | Manage slots, finish cooking, view history |
| `/admin/dashboard/users` | Manage users |

Dashboard pages are client components. Each one calls `requireAuth(router, 'admin')`, then loads data into local state. There is no shared store, and each page renders its own `Sidebar`.

The orders page opens filtered to today's `dateCooked`, sorted by `timeCooked`.

## API routes

Each handler verifies the token, connects to the database, runs its query and returns JSON. This is repeated per handler; there is no shared middleware.

`lib/mongodb.js` caches the connection on `global`, so hot reloads and warm serverless functions reuse it.

## Authentication

1. (Removed.) `POST /api/login` checked the bcrypt hash and returns a JWT holding `userId`, `email` and `role`. It has no expiry.
2. The browser keeps `token` and `user` in localStorage.
3. The axios client adds `Authorization: Bearer <token>`. On a 401 it clears both and goes to `/login`.

| Area | Who the API allows |
|---|---|
| Orders, slots | Any logged-in user |
| List, create, update, delete users | Admins, checked against the database |
| Get one user | Any logged-in user |

The admin check on pages runs in the browser and protects nothing by itself.
