import { SESSION_COOKIE, userForToken } from './auth.ts';
import { AppError, invalid } from './errors.ts';
import { MAX_FILE_BYTES, readBrief, type BriefFile } from './files.ts';
import type { SessionUser } from './permissions.ts';

type Params = Record<string, string>;
type Context = { params: Promise<Params> };

export function sessionToken(request: Request): string | undefined {
  const cookie = request.headers.get('cookie') ?? '';
  return cookie.split(/;\s*/).find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1);
}

/** Wraps a handler that needs a signed-in user. Services then check the role and organisation. */
export function authed(handler: (user: SessionUser, request: Request, params: Params) => Promise<unknown>) {
  return publicRoute(async (request, params) => {
    const user = await userForToken(sessionToken(request));
    if (!user) throw new AppError(401, 'signed_out', 'Sign in to continue.');
    return handler(user, request, params);
  });
}

/** Turns results into JSON and errors into safe messages; nothing internal reaches the browser. */
export function publicRoute(handler: (request: Request, params: Params) => Promise<unknown>) {
  return async (request: Request, context: Context): Promise<Response> => {
    try {
      checkOrigin(request);
      const result = await handler(request, await context.params);
      return result instanceof Response ? result : Response.json(result ?? { ok: true }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
      if (error instanceof AppError) return Response.json({ error: { code: error.code, message: error.message } }, { status: error.status });
      console.error('[api]', request.method, new URL(request.url).pathname, error);
      return Response.json({ error: { code: 'server_error', message: 'Something went wrong on our side. Try again.' } }, { status: 500 });
    }
  };
}

/** Blocks other sites from submitting on a signed-in user's behalf (in addition to the SameSite cookie). */
function checkOrigin(request: Request): void {
  const origin = request.headers.get('origin');
  if (request.method === 'GET' || !origin) return;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? new URL(request.url).host;
  if (URL.parse(origin)?.host !== host) throw new AppError(403, 'bad_origin', 'That request came from another site.');
}

export async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError(400, 'bad_request', 'Send a JSON object.');
  return body as Record<string, unknown>;
}

/** The brief sent with an upload form, checked and read. */
export async function briefFrom(request: Request): Promise<BriefFile> {
  if (Number(request.headers.get('content-length')) > MAX_FILE_BYTES + 10_000) {
    throw new AppError(413, 'too_large', 'That file is over the 2 MB limit.');
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File) || !file.name) throw invalid('Choose a file to upload.');
  return readBrief(file.name, new Uint8Array(await file.arrayBuffer()));
}
