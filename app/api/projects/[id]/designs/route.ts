import { authed, jsonBody } from '@/lib/http.ts';
import { startDesign } from '@/lib/services/projects.ts';

export const POST = authed(async (user, request, { id }) => startDesign(user, id!, await jsonBody(request)));
