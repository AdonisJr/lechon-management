// A PostgreSQL for development, with no installation and no account.
// Data is kept in .data/pglite. Usage: npm run db:local, then in .env.local:
//   DATABASE_URL=postgres://postgres@127.0.0.1:5433/postgres
//   DATABASE_POOL_MAX=1
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { mkdirSync } from 'node:fs';

mkdirSync('./.data', { recursive: true });
const db = await PGlite.create('./.data/pglite');
const server = new PGLiteSocketServer({ db, port: Number(process.env.LOCAL_DB_PORT) || 5433, host: '127.0.0.1' });
await server.start();
console.log('Local database running on 127.0.0.1:5433. Press Ctrl+C to stop.');
process.on('SIGINT', async () => {
  await server.stop();
  await db.close();
  process.exit(0);
});
