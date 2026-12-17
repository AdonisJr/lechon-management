// Creates an admin with a random password, shown once.
// Usage: npm run db:admin -- "Your Name" you@example.com
import { randomBytes } from 'node:crypto';
import { getDb } from '../src/server/db/client.js';
import { createUser } from '../src/server/services/users.js';

const [name, email] = process.argv.slice(2);
if (!name || !/^\S+@\S+\.\S+$/.test(email ?? '')) {
  console.error('Usage: npm run db:admin -- "Your Name" you@example.com');
  process.exit(1);
}
const db = getDb();
const password = randomBytes(9).toString('base64url');
try {
  await createUser(db, null, { name, email, role: 'admin', password });
  console.log(`Admin created. Log in at /app/login as ${email.toLowerCase()} with: ${password}`);
  console.log('Change it on the Account page after logging in.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
await db.$client.end();
