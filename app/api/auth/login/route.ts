import { login, SESSION_COOKIE, SESSION_SECONDS } from '@/lib/auth.ts';
import { jsonBody, publicRoute } from '@/lib/http.ts';

export const POST = publicRoute(async (request) => {
  const { email, password } = await jsonBody(request);
  const { token } = await login(email, password);
  const secure = process.env.NODE_ENV === 'production' && new URL(request.url).hostname !== 'localhost' ? '; Secure' : '';
  return Response.json(
    { ok: true },
    { headers: { 'Set-Cookie': `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_SECONDS}${secure}` } },
  );
});
