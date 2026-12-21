import { AppError, invalid } from '@/lib/errors.ts';
import { MAX_FILE_BYTES, readBrief } from '@/lib/files.ts';
import { authed } from '@/lib/http.ts';
import { requireCan } from '@/lib/permissions.ts';
import { getProject, listVersions, uploadVersion } from '@/lib/services/projects.ts';

export const GET = authed((user, _request, { id }) => listVersions(user, id!));

export const POST = authed(async (user, request, { id }) => {
  // Check access before reading the file, so nobody else can make the server parse uploads.
  requireCan(user, 'uploadVersion');
  await getProject(user, id!);
  if (Number(request.headers.get('content-length')) > MAX_FILE_BYTES + 10_000) {
    throw new AppError(413, 'too_large', 'That file is over the 2 MB limit.');
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File) || !file.name) throw invalid('Choose a file to upload.');
  return uploadVersion(user, id!, await readBrief(file.name, new Uint8Array(await file.arrayBuffer())));
});
