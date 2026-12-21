import { authed, briefFrom } from '@/lib/http.ts';
import { requireCan } from '@/lib/permissions.ts';
import { getProject, listVersions, uploadVersion } from '@/lib/services/projects.ts';

export const GET = authed((user, _request, { id }) => listVersions(user, id!));

export const POST = authed(async (user, request, { id }) => {
  // Check access before reading the file, so nobody else can make the server parse uploads.
  requireCan(user, 'uploadVersion');
  await getProject(user, id!);
  return uploadVersion(user, id!, await briefFrom(request));
});
