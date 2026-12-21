import { authed } from '@/lib/http.ts';
import { listApprovedChanges } from '@/lib/services/changes.ts';

export const GET = authed((user) => listApprovedChanges(user));
