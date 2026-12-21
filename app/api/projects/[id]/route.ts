import { authed } from '@/lib/http.ts';
import { getProject } from '@/lib/services/projects.ts';

export const GET = authed((user, _request, { id }) => getProject(user, id!));
