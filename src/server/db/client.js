import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';

let db = null;

/**
 * The database. The connection pool is kept across hot reloads in development (one per server process).
 * The Drizzle wrapper is not: it remembers each table's columns, so it is rebuilt whenever this module
 * reloads, such as after a schema change, or new columns would be missing from its queries.
 */
export function getDb() {
  if (db) return db;
  if (!globalThis.__lechonPool) {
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
    globalThis.__lechonPool = pool;
  }
  db = drizzle(globalThis.__lechonPool, { schema, casing: 'snake_case' });
  return db;
}
