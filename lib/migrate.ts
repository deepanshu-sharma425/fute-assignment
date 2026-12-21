import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { getDb } from './db.ts';

const dir = path.resolve('db/migrations');

/** Applies each db/migrations/*.sql file once, in name order. */
export async function migrate(): Promise<string[]> {
  const db = await getDb();
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const done = await db.transaction((tx) => tx.query<{ name: string }>('SELECT name FROM schema_migrations'));
  const applied = new Set(done.rows.map((r) => r.name));
  const pending = readdirSync(dir).filter((f) => f.endsWith('.sql') && !applied.has(f)).sort();
  for (const name of pending) {
    const sql = readFileSync(path.join(dir, name), 'utf8');
    // One simple-protocol batch, so the file and its bookkeeping row commit together or not at all.
    await db.exec(`BEGIN;\n${sql}\nINSERT INTO schema_migrations (name) VALUES ('${name}');\nCOMMIT;`);
  }
  return pending;
}
