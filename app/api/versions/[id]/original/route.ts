import { authed } from '@/lib/http.ts';
import { getVersion } from '@/lib/services/projects.ts';

export const GET = authed(async (user, _request, { id }) => {
  const version = await getVersion(user, id!);
  return new Response(new Uint8Array(version.original), {
    headers: {
      'Content-Type': version.mimeType,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(version.filename)}`,
      'Cache-Control': 'private, no-store',
    },
  });
});
