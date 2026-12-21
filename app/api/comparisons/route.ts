import { authed } from '@/lib/http.ts';
import { listOpenComparisons } from '@/lib/services/changes.ts';

export const GET = authed((user) => listOpenComparisons(user));
