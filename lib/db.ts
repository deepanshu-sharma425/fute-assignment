import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** The one query interface the app uses. Both `pg` and PGlite satisfy it. */
export interface Tx {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

interface Database {
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

// Kept on globalThis so Next.js hot reload does not open a second database.
const store = globalThis as unknown as { __pcdDb?: Promise<Database> };

export function getDb(): Promise<Database> {
  store.__pcdDb ??= open().catch((error) => {
    store.__pcdDb = undefined; // let the next request try again
    throw error;
  });
  return store.__pcdDb;
}

export async function closeDb(): Promise<void> {
  const db = await store.__pcdDb;
  store.__pcdDb = undefined;
  await db?.close();
}

/**
 * Run work for one organisation. This is how every request touches tenant data:
 * the transaction drops to the pcd_app role and sets app.org_id, so Postgres
 * row-level security hides other organisations even if a query forgets its filter.
 */
export async function withOrg<T>(orgId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    await tx.query('SET LOCAL ROLE pcd_app');
    await tx.query("SELECT set_config('app.org_id', $1, true)", [orgId]);
    return fn(tx);
  });
}

/** Bypasses row-level security. Only for login/sessions and onboarding, which run before an organisation is known. */
export async function withSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return (await getDb()).transaction(fn);
}

async function open(): Promise<Database> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set. Run "npm run setup" or see .env.example.');
  return url.startsWith('pglite://') ? openPglite(url.slice('pglite://'.length)) : openPostgres(url);
}

async function openPostgres(connectionString: string): Promise<Database> {
  const { Pool } = await import('pg');
  const pool = new Pool({ connectionString, max: 5, connectionTimeoutMillis: 8000, idleTimeoutMillis: 10000 });
  pool.on('error', (error) => console.error('[db] idle connection error', error.message));
  return {
    async transaction(fn) {
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query('BEGIN');
        const result = await fn(client as unknown as Tx);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => (broken = true));
        throw error;
      } finally {
        client.release(broken);
      }
    },
    exec: async (sql) => void (await pool.query(sql)),
    close: () => pool.end(),
  };
}

async function openPglite(dir: string): Promise<Database> {
  const { PGlite } = await import('@electric-sql/pglite');
  const release = dir === 'memory' ? () => {} : lock(dir);
  const pg = await PGlite.create(dir === 'memory' ? undefined : path.resolve(dir));
  return {
    transaction: (fn) => pg.transaction((tx) => fn(tx as unknown as Tx)) as ReturnType<typeof fn>,
    exec: async (sql) => void (await pg.exec(sql)),
    close: async () => {
      await pg.close();
      release();
    },
  };
}

/** PGlite is single-process: two processes on one directory corrupt it, so refuse early. */
function lock(dir: string): () => void {
  mkdirSync(dir, { recursive: true });
  const file = `${path.resolve(dir)}.lock`;
  let owner = 0;
  try {
    owner = Number(readFileSync(file, 'utf8'));
  } catch {
    // no lock file
  }
  if (owner && owner !== process.pid && isRunning(owner)) {
    throw new Error(`The local database is in use by process ${owner}. Stop the dev server first, or use Postgres.`);
  }
  writeFileSync(file, String(process.pid));
  const release = () => rmSync(file, { force: true });
  process.once('exit', release);
  return release;
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
