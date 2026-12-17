import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as schema from '../src/server/db/schema.js';
import { createUser } from '../src/server/services/users.js';

/** A fresh in-memory PostgreSQL with the real migrations applied, plus one admin. */
export async function testDb() {
  const db = drizzle(new PGlite(), { schema, casing: 'snake_case' });
  await migrate(db, { migrationsFolder: './drizzle' });
  const admin = await createUser(db, null, { name: 'Ana', email: 'ana@test.com', role: 'admin', password: 'password-1' });
  return { db, admin };
}
