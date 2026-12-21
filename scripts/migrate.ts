import { closeDb } from '../lib/db.ts';
import { migrate } from '../lib/migrate.ts';

const applied = await migrate();
console.log(applied.length ? `Applied ${applied.join(', ')}` : 'Database is up to date.');
await closeDb();
