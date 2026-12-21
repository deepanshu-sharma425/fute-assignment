import { logout, SESSION_COOKIE } from '@/lib/auth.ts';
import { publicRoute, sessionToken } from '@/lib/http.ts';

export const POST = publicRoute(async (request) => {
  await logout(sessionToken(request));
  return Response.json({ ok: true }, { headers: { 'Set-Cookie': `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` } });
});
