// Usage: npm run onboard -- config/organisations/beta.json
import { closeDb } from '../lib/db.ts';
import { onboard } from '../lib/onboard.ts';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('Usage: npm run onboard -- config/organisations/<name>.json');
  process.exit(1);
}
for (const file of files) {
  const { name, users } = await onboard(file, process.env.SEED_PASSWORD ?? '');
  console.log(`Onboarded ${name}: ${users.join(', ')}`);
}
await closeDb();
