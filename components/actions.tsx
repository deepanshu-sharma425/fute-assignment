'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent, type ReactNode } from 'react';

/** Posts to the API, refreshes the page's server data on success, and keeps a readable error on failure. */
function useAction() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [refreshing, startTransition] = useTransition();

  async function send(url: string, body: FormData | object, then?: string): Promise<boolean> {
    setSending(true);
    setError(null);
    try {
      const response = await fetch(url, body instanceof FormData
        ? { method: 'POST', body }
        : { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
      const result = await response.json().catch(() => null);
      if (!response.ok) setError(result?.error?.message ?? 'The server did not answer properly. Try again.');
      startTransition(() => {
        if (response.ok && then) router.replace(then);
        router.refresh(); // on failure too: a failed comparison has a new saved state to show
      });
      return response.ok;
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
      return false;
    } finally {
      setSending(false);
    }
  }
  return { send, error, busy: sending || refreshing };
}

const Problem = ({ children }: { children: ReactNode }) => (children ? <p className="notice bad" role="alert">{children}</p> : null);

export function LoginForm() {
  const { send, error, busy } = useAction();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void send('/api/auth/login', Object.fromEntries(new FormData(event.currentTarget)), '/');
  };
  return (
    <form className="stack" onSubmit={submit}>
      <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="username" required autoFocus /></div>
      <div className="field"><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" required /></div>
      <Problem>{error}</Problem>
      <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}

export function SignOut() {
  const { send, busy } = useAction();
  return <button className="link small" disabled={busy} onClick={() => void send('/api/auth/logout', {}, '/login')}>Sign out</button>;
}

export function UploadForm({ projectId, first }: { projectId: string; first: boolean }) {
  const { send, error, busy } = useAction();
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (await send(`/api/projects/${projectId}/versions`, new FormData(form))) form.reset();
  };
  return (
    <form className="sheet pad stack" onSubmit={submit}>
      <h2>{first ? 'Upload the first brief' : 'Upload a revised brief'}</h2>
      <div className="field">
        <label htmlFor="file">Brief file</label>
        <input id="file" name="file" type="file" accept=".txt,.pdf,text/plain,application/pdf" required aria-describedby="file-help" />
        <p id="file-help" className="muted small">TXT or text-based PDF, up to 2 MB.{first ? ' This becomes the baseline for later changes.' : ''}</p>
      </div>
      <Problem>{error}</Problem>
      <button disabled={busy}>{busy ? 'Uploading…' : 'Upload'}</button>
    </form>
  );
}

export function RunComparison({ comparisonId, label, quiet, then }: { comparisonId: string; label: string; quiet?: boolean; then?: string }) {
  const { send, error, busy } = useAction();
  return (
    <div className="stack">
      <div><button className={quiet ? 'plain' : undefined} disabled={busy} onClick={() => void send(`/api/comparisons/${comparisonId}/run`, {}, then)}>{busy ? 'Comparing…' : label}</button></div>
      <Problem>{error}</Problem>
    </div>
  );
}

export function DecisionForm({ changeId, canApprove, commentAlways }: { changeId: string; canApprove: boolean; commentAlways: boolean }) {
  const { send, error, busy } = useAction();
  const [comment, setComment] = useState('');
  const decide = (decision: 'approved' | 'rejected') => void send(`/api/changes/${changeId}/decision`, { decision, comment });
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor={`comment-${changeId}`}>Comment</label>
        <textarea id={`comment-${changeId}`} rows={2} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} aria-describedby={`help-${changeId}`} />
        <p id={`help-${changeId}`} className="muted small">{commentAlways ? 'Required for every decision.' : 'Required if you reject.'}</p>
      </div>
      <Problem>{error}</Problem>
      <div className="row">
        <button disabled={busy || !canApprove} onClick={() => decide('approved')}>Approve</button>
        <button className="reject" disabled={busy} onClick={() => decide('rejected')}>Reject</button>
      </div>
    </div>
  );
}

export function MarkRead({ alertId }: { alertId: string }) {
  const { send, busy, error } = useAction();
  return <>{error ? <span className="status bad">{error}</span> : null}<button className="link small" disabled={busy} onClick={() => void send(`/api/alerts/${alertId}/read`, {})}>Mark as read</button></>;
}
