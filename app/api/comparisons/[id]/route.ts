import { authed } from '@/lib/http.ts';
import { getComparison } from '@/lib/services/changes.ts';

export const GET = authed((user, _request, { id }) => getComparison(user, id!));
