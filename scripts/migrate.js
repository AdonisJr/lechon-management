// Brings the database in DATABASE_URL up to date, then adds starting data to empty tables.
// Usage: npm run db:migrate
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { getDb } from '../src/server/db/client.js';
import { seed } from '../src/server/db/seed.js';

const db = getDb();
await migrate(db, { migrationsFolder: './drizzle' });
await seed(db);
console.log('Database is up to date.');
await db.$client.end();
