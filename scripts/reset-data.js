// Deletes test data from the database in DATABASE_URL so the business can start fresh.
// Usage: npm run db:reset             delete customers, bookings, payments and everything that follows them
//        npm run db:reset -- --setup  also reset products, packages, payment methods, settings,
//                                     slaughterhouses and cooking slots to the starting ones
// User accounts are always kept; remove people on the Users page instead.
// Shows what would be deleted and asks you to type "reset" first. Nothing is deleted without that.
import { createInterface } from 'node:readline/promises';
import { sql } from 'drizzle-orm';
import { getDb } from '../src/server/db/client.js';
import { seed } from '../src/server/db/seed.js';

// Order does not matter with CASCADE; listed from the newest records back to customers.
const BUSINESS = [
  'pickup_photos', 'pickup_notices', 'cooking_run_items', 'cooking_runs', 'preparation_records', 'slaughterhouse_records',
  'payments', 'animal_status_history', 'animals', 'booking_items', 'bookings', 'booking_counters', 'customers', 'activity_logs',
];
const SETUP = ['cooking_slots', 'slaughterhouses', 'packages', 'products', 'payment_methods', 'settings'];

const setup = process.argv.includes('--setup');
const tables = setup ? [...BUSINESS, ...SETUP] : BUSINESS;
const db = getDb();

try {
  const where = (() => {
    try { const u = new URL(process.env.DATABASE_URL); return `${u.hostname}${u.pathname}`; } catch { return 'the database in DATABASE_URL'; }
  })();
  console.log(`\nDatabase: ${where}\n`);
  console.log('This deletes, and cannot be undone:');
  for (const table of tables) {
    const { rows } = await db.execute(sql.raw(`select count(*)::int as n from "${table}"`));
    console.log(`  ${table.padEnd(24)} ${rows[0].n}`);
  }
  console.log(setup
    ? '\nProducts, packages, payment methods, settings, slaughterhouses and cooking slots go back to the starting ones.'
    : '\nKept: user accounts, products and packages, payment methods, settings, slaughterhouses and cooking slots.');
  console.log('Booking numbers and animal codes start again from 0001.\n');

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question('Type "reset" to delete this data, anything else to stop: ')).trim();
  rl.close();
  if (answer !== 'reset') {
    console.log('Stopped. Nothing was deleted.');
  } else {
    await db.transaction(async (tx) => {
      await tx.execute(sql.raw(`truncate table ${tables.map((t) => `"${t}"`).join(', ')} restart identity cascade`));
    });
    if (setup) await seed(db);
    console.log('Done. The data above was deleted.');
  }
} finally {
  await db.$client.end();
}
