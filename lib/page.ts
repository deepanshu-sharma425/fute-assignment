import { cookies } from 'next/headers';
import { forbidden, notFound, redirect } from 'next/navigation';
import { SESSION_COOKIE, userForToken } from './auth.ts';
import { AppError } from './errors.ts';
import type { SessionUser } from './permissions.ts';

export async function currentUser(): Promise<SessionUser> {
  const user = await userForToken((await cookies()).get(SESSION_COOKIE)?.value);
  if (!user) redirect('/login');
  return user;
}

/** Pages call the same services as the API. This turns their refusals into the matching page and HTTP status. */
export async function load<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof AppError && error.status === 404) notFound();
    if (error instanceof AppError && error.status === 403) forbidden();
    throw error;
  }
}

const dateTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
export const when = (date: Date | string) => `${dateTime.format(new Date(date))} UTC`;
