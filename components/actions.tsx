'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import type { DemoOrg } from '@/components/login.tsx';

/** Posts to the API, refreshes the page's server data on success, and keeps a readable error on failure. */
function useAction() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [refreshing, startTransition] = useTransition();

  async function send(url: string, body: FormData | object, then?: string | ((result: any) => string)): Promise<boolean> {
    setSending(true);
    setError(null);
    try {
      const response = await fetch(url, body instanceof FormData
        ? { method: 'POST', body }
        : { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
      const result = await response.json().catch(() => null);
      if (!response.ok) setError(result?.error?.message ?? 'The server did not answer properly. Try again.');
      startTransition(() => {
        if (response.ok && then) router.replace(typeof then === 'string' ? then : then(result));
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

const domain = (email: string) => email.split('@')[1]?.toLowerCase();

/** The organisation switch only changes what is shown here. The account itself decides which organisation opens. */
export function LoginForm({ orgs, org, onOrg }: { orgs: DemoOrg[]; org: DemoOrg; onOrg: (org: DemoOrg) => void }) {
  const { send, error, busy } = useAction();
  const email = useRef<HTMLInputElement>(null);
  const password = useRef<HTMLInputElement>(null);
  const ownerOf = (address: string) => orgs.find((o) => o.emails.some((known) => domain(known) === domain(address)));
  const choose = (next: DemoOrg) => {
    const owner = ownerOf(email.current!.value);
    if (owner && owner !== next) email.current!.value = '';
    onOrg(next);
  };
  const fill = (address: string) => {
    email.current!.value = address;
    password.current!.focus();
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void send('/api/auth/login', Object.fromEntries(new FormData(event.currentTarget)), '/');
  };
  return (
    <form className="stack" onSubmit={submit}>
      <div className="segments orgs" role="group" aria-label="Organisation">
        {orgs.map((o) => <button key={o.name} type="button" aria-pressed={o === org} onClick={() => choose(o)}>{o.name}</button>)}
      </div>
      <div className="field"><label htmlFor="email">Email</label><input ref={email} id="email" name="email" type="email" autoComplete="username" required autoFocus onChange={(e) => onOrg(ownerOf(e.target.value) ?? org)} /></div>
      <div className="field"><label htmlFor="password">Password</label><input ref={password} id="password" name="password" type="password" autoComplete="current-password" required /></div>
      <Problem>{error}</Problem>
      <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      <section className="accounts" aria-label={`${org.name} demo accounts`}>
        <p className="muted small">Demo accounts. Choose one to fill in its email.</p>
        <ul key={org.name}>
          {org.emails.map((address) => <li key={address}><button type="button" className="link" onClick={() => fill(address)}>{address}</button></li>)}
        </ul>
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

/** Opens another design of the project. Its baseline is the first brief a designer uploads to it. */
export function NewDesign({ projectId, next }: { projectId: string; next: number }) {
  const { send, error, busy } = useAction();
  const [form, setForm] = useState<'towers' | 'court'>('court');
  return (
    <section className="stack">
      <h2>Start design {next}</h2>
      <p className="muted">It gets its own baseline, versions, approvals and 3D model. What is approved here stays as it is.</p>
      <div className="segments orgs" role="group" aria-label="Layout of the 3D model">
        {(['towers', 'court'] as const).map((f) => <button key={f} type="button" aria-pressed={form === f} onClick={() => setForm(f)}>{f === 'towers' ? 'Towers' : 'Courtyard'}</button>)}
      </div>
      <Problem>{error}</Problem>
      <div><button disabled={busy} onClick={() => void send(`/api/projects/${projectId}/designs`, { form }, ({ id }) => `/projects/${id}`)}>Start design {next}</button></div>
    </section>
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
