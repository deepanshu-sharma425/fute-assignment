import { authed, briefFrom } from '@/lib/http.ts';
import { requireCan } from '@/lib/permissions.ts';
import { addDesign, getProject } from '@/lib/services/projects.ts';

export const POST = authed(async (user, request, { id }) => {
  // Check access before reading the file, as for any other upload.
  requireCan(user, 'uploadVersion');
  await getProject(user, id!);
  return addDesign(user, id!, await briefFrom(request));
});
