import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';

// One pool per server process, kept across hot reloads in development.
export function getDb() {
  if (!globalThis.__lechonDb) {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL is not set. Add it to .env.local; see docs/wiki/development.md.');
    }
    const pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: Number(process.env.DATABASE_POOL_MAX) || 5,
      idleTimeoutMillis: 10_000,
    });
    // Neon drops idle connections when it sleeps; without a listener that would crash the process.
    pool.on('error', (error) => console.error('Idle database connection lost:', error.message));
    globalThis.__lechonDb = drizzle(pool, { schema, casing: 'snake_case' });
  }
  return globalThis.__lechonDb;
}
