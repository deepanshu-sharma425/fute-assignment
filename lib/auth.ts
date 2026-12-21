import { createHash, randomBytes } from 'node:crypto';
import { withSystem } from './db.ts';
import { AppError } from './errors.ts';
import { hashPassword, verifyPassword } from './passwords.ts';
import type { SessionUser } from './permissions.ts';

export const SESSION_COOKIE = 'pcd_session';
export const SESSION_SECONDS = 8 * 60 * 60;
const MAX_FAILURES = 10; // per email, per 15 minutes

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

// Compared against when the email is unknown, so both cases take the same time.
let decoy: Promise<string> | undefined;

export async function login(emailInput: unknown, password: unknown): Promise<{ token: string }> {
  if (typeof emailInput !== 'string' || typeof password !== 'string' || !emailInput.trim() || !password) {
    throw new AppError(422, 'invalid', 'Enter your email and password.');
  }
  const email = emailInput.trim().toLowerCase();

  const { user, failures } = await withSystem(async (tx) => {
    const u = await tx.query<{ id: string; password_hash: string }>('SELECT id, password_hash FROM users WHERE email = $1', [email]);
    const f = await tx.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM login_failures WHERE email = $1 AND at > now() - interval '15 minutes'",
      [email],
    );
    return { user: u.rows[0], failures: f.rows[0]!.n };
  });
  if (failures >= MAX_FAILURES) {
    throw new AppError(429, 'too_many_attempts', 'Too many failed sign-ins. Try again in 15 minutes.');
  }

  const hash = user?.password_hash ?? (await (decoy ??= hashPassword('decoy')));
  const correct = await verifyPassword(password, hash);
  if (!user || !correct) {
    await withSystem((tx) => tx.query('INSERT INTO login_failures (email) VALUES ($1)', [email.slice(0, 200)]));
    throw new AppError(401, 'bad_credentials', 'That email and password do not match.');
  }

  const token = randomBytes(32).toString('base64url');
  await withSystem(async (tx) => {
    await tx.query('DELETE FROM login_failures WHERE email = $1', [email]);
    await tx.query('DELETE FROM sessions WHERE expires_at < now()');
    await tx.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3))', [
      sha256(token),
      user.id,
      SESSION_SECONDS,
    ]);
  });
  return { token };
}

/** The organisation always comes from the session row, never from anything the browser sends. */
export async function userForToken(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  return withSystem(async (tx) => {
    const { rows } = await tx.query<SessionUser>(
      `SELECT u.id, u.org_id AS "orgId", u.name, u.email, u.role, u.department
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > now()`,
      [sha256(token)],
    );
    return rows[0] ?? null;
  });
}

export async function logout(token: string | undefined): Promise<void> {
  if (token) await withSystem((tx) => tx.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]));
}
