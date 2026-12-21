import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { login, SESSION_COOKIE } from '@/lib/auth.ts';
import { closeDb, withSystem } from '@/lib/db.ts';
import { migrate } from '@/lib/migrate.ts';
import { onboard } from '@/lib/onboard.ts';

/**
 * A fresh database for each test file: in-memory by default, or a throwaway database
 * on a real server when TEST_DATABASE_URL is set (used in CI).
 */
export async function startDatabase(): Promise<() => Promise<void>> {
  const server = process.env.TEST_DATABASE_URL;
  let drop = async () => {};
  if (server) {
    const name = `pcd_test_${randomBytes(6).toString('hex')}`;
    await admin(server, `CREATE DATABASE ${name}`);
    const url = new URL(server);
    url.pathname = `/${name}`;
    process.env.DATABASE_URL = url.href;
    drop = () => admin(server, `DROP DATABASE ${name}`);
  } else {
    process.env.DATABASE_URL = 'pglite://memory';
  }
  if (server) await withServerLock(server, migrate);
  else await migrate();
  await onboard('config/organisations/alpha.json', process.env.SEED_PASSWORD!);
  await onboard('config/organisations/beta.json', process.env.SEED_PASSWORD!);
  return async () => {
    await closeDb();
    await drop();
  };
}

/** Roles are shared by the whole server, so test files must not create pcd_app at the same moment. */
async function withServerLock(connectionString: string, work: () => Promise<unknown>) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock(7301)');
    await work();
  } finally {
    await client.end(); // releases the lock
  }
}

async function admin(connectionString: string, sql: string) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  await client.query(sql).finally(() => client.end());
}

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
export type Person = Awaited<ReturnType<typeof signIn>>;

/** Signs in for real and calls route handlers with the resulting cookie, as a browser would. */
export async function signIn(email: string) {
  const { token } = await login(email, process.env.SEED_PASSWORD);
  return async (handler: Handler, id = '', init: { json?: unknown; file?: File } = {}) => {
    const headers: Record<string, string> = { cookie: `${SESSION_COOKIE}=${token}` };
    let body: string | FormData | undefined;
    if (init.file) {
      body = new FormData();
      body.set('file', init.file);
    } else if ('json' in init) {
      body = JSON.stringify(init.json);
      headers['content-type'] = 'application/json';
    }
    const response = await handler(new Request('http://localhost/api', { method: body ? 'POST' : 'GET', headers, body }), { params: Promise.resolve({ id }) });
    return { status: response.status, body: (await response.json()) as any };
  };
}

export const sample = (name: string) => new File([readFileSync(`samples/${name}`)], name, { type: 'text/plain' });
export const textFile = (text: string, name = 'brief.txt') => new File([text], name, { type: 'text/plain' });

export async function projectId(code: string): Promise<string> {
  const { rows } = await withSystem((tx) => tx.query<{ id: string }>('SELECT id FROM projects WHERE code = $1', [code]));
  return rows[0]!.id;
}
