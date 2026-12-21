'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type CSSProperties, type FormEvent, type ReactNode } from 'react';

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

export function LoginForm({ accounts }: { accounts: { name: string; color: string; emails: string[] }[] }) {
  const { send, error, busy } = useAction();
  const form = useRef<HTMLFormElement>(null);
  const fill = (email: string) => {
    const { email: address, password } = form.current!.elements as unknown as Record<string, HTMLInputElement>;
    address!.value = email;
    password!.focus();
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void send('/api/auth/login', Object.fromEntries(new FormData(event.currentTarget)), '/');
  };
  return (
    <form className="stack" ref={form} onSubmit={submit}>
      <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="username" required autoFocus /></div>
      <div className="field"><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" required /></div>
      <Problem>{error}</Problem>
      <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      <section className="accounts" aria-label="Demo accounts">
        <p className="muted small">Demo accounts. Choose one to fill in its email.</p>
        {accounts.map((org) => (
          <div key={org.name}>
            <h2 style={{ '--accent': org.color } as CSSProperties}>{org.name}</h2>
            {org.emails.map((email) => <button key={email} type="button" className="link" onClick={() => fill(email)}>{email}</button>)}
          </div>
        ))}
      </section>
    </form>
  );
}

export function SignOut() {
  const { send, busy } = useAction();
  return <button className="link small" disabled={busy} onClick={() => void send('/api/auth/logout', {}, '/login')}>Sign out</button>;
}

export function UploadForm({ projectId, first }: { projectId: string; first: boolean }) {
  const { send, error, busy } = useAction();
  const [file, setFile] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (await send(`/api/projects/${projectId}/versions`, new FormData(form))) {
      form.reset();
      setFile(null);
    }
  };
  return (
    <form className="upload stack" onSubmit={submit}>
      <h2>{first ? 'Upload the first brief' : 'Upload a revised brief'}</h2>
      {/* The file input covers the whole area, so clicking, dropping and the keyboard all work without extra code. */}
      <div className={`drop${over ? ' over' : ''}${file ? ' ready' : ''}`} onDragEnter={() => setOver(true)} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}>
        <svg viewBox="0 0 48 48" aria-hidden="true"><path className="page" d="M12 6h16l8 8v28H12Z" /><path className="page" d="M28 6v8h8" /><path className="arrow" d="M24 35V22m-6 6 6-6 6 6" /></svg>
        <label htmlFor="file">{file ?? 'Drop a file here or choose one'}</label>
        <p id="file-help" className="muted small">TXT or text-based PDF, up to 2 MB.{first ? ' This becomes the baseline for later changes.' : ''}</p>
        <input id="file" name="file" type="file" accept=".txt,.pdf,text/plain,application/pdf" required disabled={busy} aria-describedby="file-help" onChange={(e) => setFile(e.target.files?.[0]?.name ?? null)} />
      </div>
      <Problem>{error}</Problem>
      <button disabled={busy}>{busy ? 'Uploading…' : 'Upload'}</button>
    </form>
  );
}

export function RunComparison({ comparisonId, label, quiet, then }: { comparisonId: string; label: string; quiet?: boolean; then?: string }) {
  const { send, error, busy } = useAction();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (busy) dialog.current?.showModal();
    else dialog.current?.close();
  }, [busy]);
  return (
    <div className="stack">
      <div><button className={quiet ? 'plain' : undefined} disabled={busy} onClick={() => void send(`/api/comparisons/${comparisonId}/run`, {}, then)}>{label}</button></div>
      <Problem>{error}</Problem>
      <dialog ref={dialog} className="comparing" aria-label="Comparing versions">
        <div className="papers" aria-hidden="true">{[0, 1].map((n) => <span key={n}>{[0, 1, 2, 3, 4, 5].map((l) => <i key={l} />)}</span>)}</div>
        <p role="status"><strong>Comparing the two versions</strong></p>
        <p className="muted">This usually takes a few seconds. Your upload is already saved.</p>
      </dialog>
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

export function PrintReport() {
  return <button type="button" className="plain" onClick={() => window.print()}>Print report</button>;
}
