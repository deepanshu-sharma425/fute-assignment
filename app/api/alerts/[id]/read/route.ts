import { authed } from '@/lib/http.ts';
import { markRead } from '@/lib/services/alerts.ts';

export const POST = authed((user, _request, { id }) => markRead(user, id!));
