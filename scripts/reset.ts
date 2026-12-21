// Clears the local embedded database so the demo can start again. Refuses to touch a real Postgres server.
// Usage: npm run db:reset [-- config/organisations/alpha.json ...]   (default: every sample organisation)
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { closeDb, getDb } from '../lib/db.ts';
import { migrate } from '../lib/migrate.ts';
import { onboard } from '../lib/onboard.ts';

const url = process.env.DATABASE_URL ?? '';
if (!/^pglite:\/\/\.data\/[\w-]+$/.test(url)) {
  console.error('db:reset only works on a local pglite://.data/<name> database.');
  process.exit(1);
}
const dir = url.slice('pglite://'.length);
if (existsSync(dir)) {
  await getDb(); // fails if the dev server is using it
  await closeDb();
  rmSync(dir, { recursive: true });
}
await migrate();
const files = process.argv.slice(2);
if (!files.length) files.push(...readdirSync('config/organisations').filter((f) => f.endsWith('.json')).sort().map((f) => `config/organisations/${f}`));
for (const file of files) console.log(`Onboarded ${(await onboard(file, process.env.SEED_PASSWORD ?? '')).name}`);
await closeDb();
