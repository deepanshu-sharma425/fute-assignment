import { authed } from '@/lib/http.ts';
import { runComparison } from '@/lib/services/comparisons.ts';

export const maxDuration = 60; // must stay above OPENAI_TIMEOUT_MS

export const POST = authed((user, _request, { id }) => runComparison(user, id!));
