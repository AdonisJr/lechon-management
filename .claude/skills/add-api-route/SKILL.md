---
name: add-api-route
description: Conventions for adding or changing API endpoints in this repo. Use when creating or editing any route.js under src/app/api, exposing a new model or field through the API, or adding a method to apiServices.js.
---

# Add or change an API route

Existing routes contain known defects (see `docs/wiki/known-issues.md`), so start from this template instead of copying one.

```js
import { NextResponse } from 'next/server';
import jwt from 'jsonwebtoken';
import connectToDatabase from '@/app/lib/mongodb';
import Thing from '@/app/models/Thing';

export async function PUT(request, { params }) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No token provided' }, { status: 401 });
    }
    jwt.verify(authHeader.substring(7), process.env.JWT_SECRET);

    await connectToDatabase();

    const { id } = await params;
    const { name, notes } = await request.json();

    const thing = await Thing.findByIdAndUpdate(
      id,
      { name, notes },
      { new: true, runValidators: true }
    );
    if (!thing) {
      return NextResponse.json({ error: 'Thing not found' }, { status: 404 });
    }
    return NextResponse.json({ message: 'Thing updated successfully', thing });
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401 });
    }
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map((e) => e.message);
      return NextResponse.json({ error: messages.join(', ') }, { status: 400 });
    }
    console.error('Update thing error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
```

`login` still signs with `JWT_SECRET || 'your-secret-key'`. With the variable set, as it must be, the two agree.

## Rules

- **Admin-only:** load the user by `decoded.userId` and return 403 unless `role === 'admin'`. Do not trust the token's role, which may be stale.
- **Input:** pick named fields from the body. Never accept `role`, `createdBy` or `slotId` unless the endpoint exists to set them.
- **Passwords:** `await bcrypt.hash(password, 12)` before saving; never return them.
- **Populate:** import every model you populate, even if it looks unused.
- **Lists:** return `{ things, pagination: { currentPage, itemsPerPage, totalItems, totalPages } }`, with `page` and `limit` defaulting to 1 and 30.
- **Order-slot links:** use the `order-slot-flow` skill.

## Finish

1. Add the method to `src/app/utils/apiServices.js`.
2. Update `docs/wiki/api.md`, and `data-model.md` if a schema changed.
3. Run `npm run build`.
4. With the dev server running, check the no-token (401) case. Before any request that writes, confirm the database is safe to change.
