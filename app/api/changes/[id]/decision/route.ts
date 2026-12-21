import { authed, jsonBody } from '@/lib/http.ts';
import { requireCan } from '@/lib/permissions.ts';
import { decideChange } from '@/lib/services/changes.ts';

export const POST = authed(async (user, request, { id }) => {
  requireCan(user, 'decideChange');
  return decideChange(user, id!, await jsonBody(request));
});
