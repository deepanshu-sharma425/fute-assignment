// Gives every account in config/organisations/ the current SEED_PASSWORD and signs them out.
// Onboarding never changes an existing account's password, so run this after changing SEED_PASSWORD.
import { readdirSync, readFileSync } from 'node:fs';
import { closeDb, withSystem } from '../lib/db.ts';
import { hashPassword } from '../lib/passwords.ts';

const password = process.env.SEED_PASSWORD ?? '';
if (password.length < 10) {
  console.error('SEED_PASSWORD must be at least 10 characters.');
  process.exit(1);
}
const emails = readdirSync('config/organisations')
  .filter((file) => file.endsWith('.json'))
  .flatMap((file) => (JSON.parse(readFileSync(`config/organisations/${file}`, 'utf8')) as { users: { email: string }[] }).users.map((u) => u.email));

for (const email of emails) {
  const hash = await hashPassword(password);
  const found = await withSystem(async (tx) => {
    const { rows } = await tx.query<{ id: string }>('UPDATE users SET password_hash = $1 WHERE email = $2 RETURNING id', [hash, email]);
    if (rows[0]) await tx.query('DELETE FROM sessions WHERE user_id = $1', [rows[0].id]);
    return rows.length > 0;
  });
  console.log(`${email}: ${found ? 'password updated' : 'no such account'}`);
}
await closeDb();
