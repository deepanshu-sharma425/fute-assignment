import type { Metadata } from 'next';
import Link from 'next/link';
import { DecisionForm, PrintReport, RunComparison } from '@/components/actions.tsx';
import { ChangeVisual } from '@/components/change-visual.tsx';
import { ChangeStatus, Impacts, Quote, Values } from '@/components/changes.tsx';
import { DepartmentPlan, listNames, ModelAnalysis, names, Progress, ReportSummary } from '@/components/report.tsx';
import { FocusOnScroll, ModelStage, StageProvider, type StageLabel } from '@/components/stage.tsx';
import { sameValue } from '@/lib/brief.ts';
import { describeDelta } from '@/lib/delta.ts';
import { partFor } from '@/lib/model/build.ts';
import { compareModels, sizeLabels } from '@/lib/model/measure.ts';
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
  const next = modelSpec(applyChanges(approved, proposed), comparison.modelConfig);
  if (next.clubhouseSqm !== now.clubhouseSqm) next.previousClubhouseSqm = now.clubhouseSqm;
  const labels: StageLabel[] = changes.filter((c) => c.status === 'pending' || c.status === 'approved').filter((c) => partFor(c.fieldKey) !== 'Overview').map((c) => ({
    part: partFor(c.fieldKey),
    name: c.field,
    now: approved.find((f) => f.key === c.fieldKey)?.value ?? 'Not set',
    next: c.status === 'pending' ? c.newValue ?? 'Removed' : c.newValue ?? undefined,
  }));
  const measures = compareModels(now, next);
  const changed = [...new Set(proposed.map((c) => partFor(c.fieldKey)))].filter((part) => part !== 'Overview');
  const reviewer = can(user, 'decideChange');
  const canRerun = status === 'ready' && changes.every((c) => c.status === 'pending');

  return (
    <>
      <div className="stack">
        <p><Link href={`/projects/${comparison.projectId}`}>{comparison.projectName}</Link></p>
        <div className="row between">
          <h1>Version {comparison.toVersion} compared with version {comparison.fromVersion}</h1>
          {changes.length ? <PrintReport /> : null}
        </div>
        <p className="muted">
          Read the stored <Link href={`/versions/${comparison.fromVersionId}`}>version {comparison.fromVersion}</Link> and <Link href={`/versions/${comparison.toVersionId}`}>version {comparison.toVersion}</Link>.
        </p>
        {status === 'ready' && comparison.provider === 'offline' ? <p className="notice">This used the offline demo rules, not AI. An administrator can turn on a real AI provider in the server settings.</p> : null}
        {comparison.errorMessage ? <p className="notice bad">{comparison.errorMessage}</p> : null}
        {comparison.warnings.map((w) => <p key={w} className="notice">{w}</p>)}
      </div>

      {status === 'queued' || status === 'failed' || comparison.stale ? (
        <RunComparison comparisonId={comparison.id} label={status === 'queued' ? 'Run AI comparison' : 'Try again'} />
      ) : status === 'analysing' ? <p>The comparison is running. Refresh this page in a moment.</p> : null}

      {status === 'ready' && !changes.length ? <p>No new differences were found, so there is nothing to approve.</p> : null}

      {changes.length ? (
        <>
          <ReportSummary changes={changes} />
          <StageProvider>
            <div className="review">
              <div className="review-model">
                <ModelStage
                  variant="panel"
                  models={proposed.length ? [{ label: 'Approved now', spec: now }, { label: 'If all are approved', spec: next }] : [{ label: 'Approved now', spec: now }]}
                  labels={labels}
                  changed={changed}
                  sizes={sizeLabels(measures)}
                  filename={`${comparison.projectName.toLowerCase().replaceAll(' ', '-')}-proposed-v${comparison.toVersion}`}
                  description={`3D illustration. ${proposed.map((c) => `${c.field}: ${c.oldValue ?? 'none'} becomes ${c.newValue ?? 'removed'}`).join('. ') || 'The approved design'}.`}
                />
                <p className="muted small">
                  Illustration only: layout, planting and anything the brief leaves out are our own.
                  {proposed.length ? ' “Differences” greys out what stays the same. Coloured frames show the proposed size, and black or white frames the size approved now.' : ''}
                </p>
              </div>
              <div className="review-changes">
                <Progress changes={changes} />
                {changes.map((change) => (
                  <FocusOnScroll key={change.id} id={`change-${change.id}`} part={partFor(change.fieldKey)}>
                    <ChangeCard change={change} approvedValue={approved.find((f) => f.key === change.fieldKey)?.value ?? null}>
                      {change.status !== 'pending' || status !== 'ready' ? null
                        : reviewer ? <DecisionForm changeId={change.id} canApprove={change.evidenceVerified} commentAlways={org.commentRequired === 'always'} />
                          : <p className="muted">A reviewer decides on this change.</p>}
                    </ChangeCard>
                  </FocusOnScroll>
                ))}
              </div>
            </div>
          </StageProvider>
          {proposed.length ? <ModelAnalysis measures={measures} /> : null}
          <DepartmentPlan changes={changes} provider={comparison.provider} />
          {canRerun ? <RunComparison comparisonId={comparison.id} label="Run the comparison again" quiet /> : null}
        </>
      ) : null}
    </>
  );
}

function ChangeCard({ change: c, approvedValue, children }: { change: Change; approvedValue: string | null; children: React.ReactNode }) {
  const moved = c.status === 'pending' && !sameValue(approvedValue, c.oldValue);
  const delta = describeDelta(c.oldValue, c.newValue);
  const decided = c.status === 'approved' || c.status === 'rejected';
  return (
    <article className="sheet change">
      <header>
        <div>
          <h2>{c.field}</h2>
          <Values from={c.oldValue} to={c.newValue} note={delta?.text} />
        </div>
        <ChangeVisual fieldKey={c.fieldKey} from={c.oldValue} to={c.newValue} delta={delta} />
      </header>
      {decided ? (
        <div className={`stamp ${c.status}`}>
          <strong>{c.status === 'approved' ? 'Approved' : 'Rejected'}</strong>
          <span>{c.reviewer}, {when(c.decidedAt!)}</span>
        </div>
      ) : c.status === 'superseded' ? <ChangeStatus status={c.status} /> : null}
      {c.comment ? <p>“{c.comment}”</p> : null}
      {c.status === 'approved' && c.impacts.length ? <p>Alerts sent to {listNames(names([c]))}.</p> : null}
      {moved ? <p className="notice">The approved value is now {approvedValue ? `“${approvedValue}”` : 'empty'}, which differs from version {c.fromVersion}.</p> : null}
      {c.evidenceProblem ? <p className="notice bad">{c.evidenceProblem} The AI may have made this up, so it cannot be approved.</p> : null}
      <div className="quotes">
        <Quote title={`Version ${c.fromVersion} says`} quote={c.oldEvidence} value={c.oldValue} />
        <Quote title={`Version ${c.toVersion} says`} quote={c.newEvidence} value={c.newValue} />
      </div>
      <Impacts impacts={c.impacts} provider={c.provider} />
      {children}
    </article>
  );
}
