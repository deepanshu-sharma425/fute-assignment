import type { Metadata } from 'next';
import Link from 'next/link';
import { Impacts, Values } from '@/components/changes.tsx';
import { currentUser, when } from '@/lib/page.ts';
import { listApprovedChanges } from '@/lib/services/changes.ts';

export const metadata: Metadata = { title: 'Approved changes' };

export default async function ApprovedChangesPage() {
  const changes = await listApprovedChanges(await currentUser());
  return (
    <>
      <h1>Approved changes</h1>
      {changes.length ? changes.map((c) => (
        <article key={c.id} className="sheet pad stack">
          <div className="stack" style={{ gap: '0.375rem' }}>
            <p className="muted small"><Link href={`/projects/${c.projectId}`}>{c.projectName}</Link>, version {c.toVersion}</p>
            <h2>{c.field}</h2>
            <Values from={c.oldValue} to={c.newValue} />
          </div>
          <Impacts impacts={c.impacts} provider={c.provider} />
          <p className="muted small">Approved by {c.reviewer}, {when(c.decidedAt!)}{c.comment ? `: “${c.comment}”` : ''}</p>
        </article>
      )) : <p className="muted">Nothing has been approved yet. Changes appear here as soon as a reviewer approves them.</p>}
    </>
  );
}
