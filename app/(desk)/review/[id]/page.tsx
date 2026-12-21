import type { Metadata } from 'next';
import Link from 'next/link';
import { DecisionForm, RunComparison } from '@/components/actions.tsx';
import { ChangeStatus, Impacts, Quote, Values } from '@/components/changes.tsx';
import { ModelViewer } from '@/components/model-viewer.tsx';
import { sameValue } from '@/lib/brief.ts';
import { applyChanges, modelSpec } from '@/lib/model/spec.ts';
import { currentUser, load, when } from '@/lib/page.ts';
import { can } from '@/lib/permissions.ts';
import { getComparison, type Change } from '@/lib/services/changes.ts';
import { getOrganisation } from '@/lib/services/projects.ts';

export const metadata: Metadata = { title: 'Review changes' };

export default async function ComparisonPage({ params }: PageProps<'/review/[id]'>) {
  const user = await currentUser();
  const [comparison, org] = await Promise.all([load(getComparison(user, (await params).id)), getOrganisation(user)]);
  const { changes, approved, status } = comparison;
  const proposed = changes.filter((c) => c.status === 'pending' && c.evidenceVerified);
  const now = modelSpec(approved, comparison.modelConfig);
  const next = { ...modelSpec(applyChanges(approved, proposed), comparison.modelConfig), previousClubhouseSqm: now.clubhouseSqm };
  if (next.previousClubhouseSqm === next.clubhouseSqm) next.previousClubhouseSqm = null;
  const canRerun = status === 'ready' && changes.every((c) => c.status === 'pending');

  return (
    <>
      <div className="stack">
        <p><Link href={`/projects/${comparison.projectId}`}>{comparison.projectName}</Link></p>
        <h1>Version {comparison.toVersion} compared with version {comparison.fromVersion}</h1>
        <p className="muted">
          Read the stored <Link href={`/versions/${comparison.fromVersionId}`}>version {comparison.fromVersion}</Link> and <Link href={`/versions/${comparison.toVersionId}`}>version {comparison.toVersion}</Link>.
          {status === 'ready' && comparison.provider && comparison.provider !== 'offline' ? ` Compared by ${comparison.provider === 'groq' ? 'Groq' : 'OpenAI'}, model ${comparison.model}. Every quote was checked against the stored files.` : ''}
        </p>
        {status === 'ready' && comparison.provider === 'offline' ? <p className="notice">This used the offline demo rules, not AI. An administrator can turn on a real AI provider in the server settings.</p> : null}
        {comparison.errorMessage ? <p className="notice bad">{comparison.errorMessage}</p> : null}
        {comparison.warnings.map((w) => <p key={w} className="notice">{w}</p>)}
      </div>

      {status === 'queued' || status === 'failed' || comparison.stale ? (
        <RunComparison comparisonId={comparison.id} label={status === 'queued' ? 'Run AI comparison' : 'Try again'} />
      ) : status === 'analysing' ? <p>The comparison is running. Refresh this page in a moment.</p> : null}

      {proposed.length ? (
        <section className="sheet" aria-label="3D comparison" style={{ overflow: 'hidden' }}>
          <ModelViewer
            models={[{ label: 'Approved now', spec: now }, { label: 'If all are approved', spec: next }]}
            filename={`${comparison.projectName.toLowerCase().replaceAll(' ', '-')}-proposed-v${comparison.toVersion}`}
            description={`Side-by-side 3D illustration. ${proposed.map((c) => `${c.field}: ${c.oldValue ?? 'none'} becomes ${c.newValue ?? 'removed'}`).join('. ')}.`}
          />
        </section>
      ) : null}

      {status === 'ready' && !changes.length ? <p>No new differences were found, so there is nothing to approve.</p> : null}
      {changes.map((change) => (
        <ChangeCard key={change.id} change={change} approvedValue={approved.find((f) => f.key === change.fieldKey)?.value ?? null}>
          {change.status === 'pending' && status === 'ready' ? (
            can(user, 'decideChange') ? <DecisionForm changeId={change.id} canApprove={change.evidenceVerified} commentAlways={org.commentRequired === 'always'} />
              : <p className="muted">A reviewer decides on this change.</p>
          ) : null}
        </ChangeCard>
      ))}
      {canRerun && changes.length ? <RunComparison comparisonId={comparison.id} label="Run the comparison again" quiet /> : null}
    </>
  );
}

function ChangeCard({ change: c, approvedValue, children }: { change: Change; approvedValue: string | null; children: React.ReactNode }) {
  const moved = c.status === 'pending' && !sameValue(approvedValue, c.oldValue);
  return (
    <article className="sheet pad stack" style={{ gap: '1.25rem' }}>
      <div className="stack" style={{ gap: '0.375rem' }}>
        <div className="row between"><h2>{c.field}</h2><ChangeStatus status={c.status} /></div>
        <Values from={c.oldValue} to={c.newValue} />
        {moved ? <p className="notice">The approved value is now {approvedValue ? `“${approvedValue}”` : 'empty'}, which differs from version {c.fromVersion}.</p> : null}
      </div>
      {c.evidenceProblem ? <p className="notice bad">{c.evidenceProblem} The AI may have made this up, so it cannot be approved.</p> : null}
      <div className="quotes">
        <Quote title={`Version ${c.fromVersion} says`} quote={c.oldEvidence} value={c.oldValue} />
        <Quote title={`Version ${c.toVersion} says`} quote={c.newEvidence} value={c.newValue} />
      </div>
      <div className="stack" style={{ gap: '0.5rem' }}><h3>Affected departments</h3><Impacts impacts={c.impacts} provider={c.provider} /></div>
      {c.reviewer ? <p>{c.status === 'approved' ? 'Approved' : 'Rejected'} by {c.reviewer}, {when(c.decidedAt!)}{c.comment ? `: “${c.comment}”` : '.'}</p> : null}
      {children}
    </article>
  );
}
