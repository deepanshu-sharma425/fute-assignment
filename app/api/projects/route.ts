import { authed } from '@/lib/http.ts';
import { listProjects } from '@/lib/services/projects.ts';

export const GET = authed((user) => listProjects(user));
