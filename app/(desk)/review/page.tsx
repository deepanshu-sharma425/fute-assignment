import type { Metadata } from 'next';
import Link from 'next/link';
import { ChangeStatus, Revision, Values } from '@/components/changes.tsx';
import { describeDelta } from '@/lib/delta.ts';
import { currentUser, load, when } from '@/lib/page.ts';
import { listDecisions, listOpenComparisons } from '@/lib/services/changes.ts';

export const metadata: Metadata = { title: 'Review' };

const waiting = { queued: 'Not compared yet', analysing: 'Comparing', failed: 'Comparison failed' };

export default async function ReviewPage() {
  const user = await currentUser();
  const [open, decisions] = await load(Promise.all([listOpenComparisons(user), listDecisions(user)]));
  return (
    <>
      <h1>Review</h1>
      <section className="stack">
        <h2>Pending</h2>
        {open.length ? (
          <ul className="timeline">
            {open.map((c) => (
              <li key={c.id}>
                <Revision no={c.toVersion} />
                <div>
                  <h3><Link href={`/review/${c.id}`}>{c.projectName}, version {c.toVersion}</Link></h3>
                  <p>{c.status === 'failed' ? c.errorMessage : c.fields.join(', ')}</p>
                  <p className="muted small">{c.uploadedBy}, {when(c.uploadedAt)}</p>
                </div>
                <span className={`status ${c.status === 'failed' ? 'bad' : 'wait'}`}>{c.status === 'ready' ? `${c.pending} waiting` : waiting[c.status]}</span>
              </li>
            ))}
          </ul>
        ) : <p className="muted">Nothing is waiting. New revisions appear here once a designer uploads them.</p>}
      </section>
      <section className="stack">
        <h2>Decision history</h2>
        {decisions.length ? (
          <ul className="sheet lines">
            {decisions.map((d) => (
              <li key={d.id} className="stack" style={{ gap: '0.25rem' }}>
                <div className="row between"><h3><Link href={`/review/${d.comparisonId}`}>{d.field}</Link></h3><ChangeStatus status={d.status} /></div>
                <Values from={d.oldValue} to={d.newValue} compact note={describeDelta(d.oldValue, d.newValue)?.text} />
                {d.comment ? <p>“{d.comment}”</p> : null}
                <p className="muted small">{d.reviewer}, {when(d.decidedAt!)}. {d.projectName}, version {d.toVersion}</p>
              </li>
            ))}
          </ul>
        ) : <p className="muted">No decisions yet.</p>}
      </section>
    </>
  );
}
