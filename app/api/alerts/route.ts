import { authed } from '@/lib/http.ts';
import { listAlerts } from '@/lib/services/alerts.ts';

export const GET = authed((user) => listAlerts(user));
