import { publicRoute } from '@/lib/http.ts';
import { withSystem } from '@/lib/db.ts';

export const dynamic = 'force-dynamic';

export const GET = publicRoute(async () => {
  await withSystem((tx) => tx.query('SELECT 1 FROM schema_migrations LIMIT 1'));
  return { ok: true };
});
