// First-time local setup: creates .env.local if needed, applies migrations and onboards the sample organisations.
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { closeDb } from '../lib/db.ts';
import { migrate } from '../lib/migrate.ts';
import { onboard } from '../lib/onboard.ts';

if (!existsSync('.env.local')) {
  const password = randomBytes(9).toString('base64url');
  writeFileSync('.env.local', readFileSync('.env.example', 'utf8').replace(/^SEED_PASSWORD=$/m, `SEED_PASSWORD=${password}`), { mode: 0o600 });
  console.log('Created .env.local with a random SEED_PASSWORD.');
}
loadEnvFile('.env.local');

const applied = await migrate();
console.log(applied.length ? `Applied ${applied.join(', ')}` : 'Database is up to date.');
for (const file of readdirSync('config/organisations').filter((f) => f.endsWith('.json')).sort()) {
  const { name, users } = await onboard(`config/organisations/${file}`, process.env.SEED_PASSWORD ?? '');
  console.log(`${name}: ${users.join(', ')}`);
}
await closeDb();
console.log('Accounts use the SEED_PASSWORD in .env.local. Next: npm run dev');
