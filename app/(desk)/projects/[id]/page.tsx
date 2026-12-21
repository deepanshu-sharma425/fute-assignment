import type { Metadata } from 'next';
import Link from 'next/link';
import { NewDesign, RunComparison, UploadForm } from '@/components/actions.tsx';
import { Swatch } from '@/components/change-visual.tsx';
import { Revision } from '@/components/changes.tsx';
import { FocusButton, ModelStage, StageProvider } from '@/components/stage.tsx';
import type { Fact } from '@/lib/brief.ts';
import { clubhousePlan, massing, partFor } from '@/lib/model/build.ts';
import { modelSpec, type ModelSpec } from '@/lib/model/spec.ts';
import { currentUser, load, when } from '@/lib/page.ts';
import { can } from '@/lib/permissions.ts';
import { getProject, listVersions, type Design, type VersionRow } from '@/lib/services/projects.ts';

export const metadata: Metadata = { title: 'Project' };

export default async function ProjectPage({ params }: PageProps<'/projects/[id]'>) {
  const user = await currentUser();
  const { id } = await params;
  const project = await load(getProject(user, id));
  const versions = can(user, 'viewUnapproved') ? await load(listVersions(user, id)) : null;
  const uploads = can(user, 'uploadVersion');
  const facts = project.facts.filter((f) => f.key !== 'project');
  const spec = modelSpec(project.facts, project.modelConfig);
  const latest = project.designs.at(-1)!;
  const side = uploads ? <UploadForm projectId={project.id} first={versions?.length === 0} />
    : can(user, 'startDesign') && latest.started ? <NewDesign projectId={project.id} next={latest.designNo + 1} /> : null;

  return (
    <>
      {facts.length ? (
        <StageProvider>
          <section className="full hero" aria-label="Approved brief">
            <ModelStage
              variant="hero"
              models={[{ label: 'Approved', spec }]}
              labels={facts.filter((f) => partFor(f.key) !== 'Overview').map((f) => ({ part: partFor(f.key), name: f.label, now: f.value }))}
              filename={`${project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-approved`}
              description={`3D illustration of ${project.name}. ${facts.map((f) => `${f.label}: ${f.value}`).join('. ')}.`}
            >
              <h1>{project.briefName}</h1>
              <p>The approved design. It changes only when a reviewer approves a change.</p>
              <Designs designs={project.designs} current={project.id} />
            </ModelStage>
            <ul className="facts">
              {facts.map((f) => (
                <li key={f.key}>
                  <FocusButton part={partFor(f.key)}>
                    <span className="fact-name">{f.label}</span>
                    <strong>{/facade/.test(f.key) ? <Swatch material={f.value} /> : null}{f.value}</strong>
                    <span className="fact-note">{drawnAs(f, spec)}</span>
                  </FocusButton>
                </li>
              ))}
            </ul>
          </section>
        </StageProvider>
      ) : (
        <div className="stack opening">
          <h1>{project.briefName}</h1>
          <Designs designs={project.designs} current={project.id} />
          <p className="muted">{uploads ? 'No brief yet. Upload version 1 and the building appears here.' : 'No approved brief yet. The building appears here once a designer uploads version 1.'}</p>
        </div>
      )}
      {versions ? (
        <div className={side ? 'columns' : undefined}>
          <section className="stack">
            <h2>Versions</h2>
            {versions.length ? <ol className="timeline" reversed>{versions.map((v, i) => <Version key={v.id} version={v} latest={i === 0} />)}</ol>
              : <p className="muted">Nothing has been uploaded.</p>}
          </section>
          {side}
        </div>
      ) : null}
    </>
  );
}

/** Moves between the designs of one project. */
function Designs({ designs, current }: { designs: Design[]; current: string }) {
  if (designs.length < 2) return null;
  return (
    <nav className="designs" aria-label="Designs">
      {designs.map((d) => <Link key={d.id} href={`/projects/${d.id}`} aria-current={d.id === current ? 'page' : undefined}>Design {d.designNo}</Link>)}
    </nav>
  );
}

/** Says how a value appears in the model, so nobody mistakes the illustration for a drawing. */
function drawnAs({ key }: Fact, spec: ModelSpec): string {
  const plan = clubhousePlan(spec.clubhouseSqm);
  if (key === 'clubhouse_area' && plan) return `Drawn to scale: ${plan.floors} ${plan.floors === 1 ? 'floor' : 'floors'}, ${+plan.width.toFixed(1)} × ${plan.depth} m`;
  if (/facade/.test(key)) return spec.facade.known ? 'Shown on the entrance and piers' : 'No preset for this material, so shown in grey';
  if (/apartment_mix/.test(key) && spec.apartments.length) return 'Sets the width of each apartment';
  if (/storeys/.test(key) && spec.storeys) return massing(spec).storeys === spec.storeys ? 'The tallest block. The others are lower' : `Drawn with ${massing(spec).storeys}, the most the model can show`;
  if (/pool/.test(key) && spec.poolLength !== null) return spec.poolLength ? `Drawn ${massing(spec).pool} m long` : 'No pool is drawn';
  if (/clubhouse_roof/.test(key)) return spec.roof ? 'Shown on the clubhouse' : 'No preset for this roof, so drawn in timber';
  if (/gallery/.test(key)) return 'The pavilion on the site';
  return 'Not shown in the model';
}

function Version({ version: v, latest }: { version: VersionRow; latest: boolean }) {
  const [text, tone] = describe(v);
  const runnable = latest && v.comparisonId && (v.comparisonStatus === 'queued' || v.comparisonStatus === 'failed');
  return (
    <li>
      <Revision no={v.versionNo} />
      <div>
        <p><Link href={`/versions/${v.id}`}>{v.filename}</Link></p>
        <p className="muted small">{v.uploadedBy}, {when(v.uploadedAt)}</p>
        <p className={`status ${tone}`}>{text}</p>
      </div>
      <div>
        {runnable ? <RunComparison comparisonId={v.comparisonId!} label={v.comparisonStatus === 'failed' ? 'Try again' : 'Run AI comparison'} then={`/review/${v.comparisonId}`} />
          : v.comparisonId ? <Link href={`/review/${v.comparisonId}`}>See changes</Link> : null}
      </div>
    </li>
  );
}

function describe(v: VersionRow): [string, 'wait' | 'good' | 'bad' | 'idle'] {
  if (!v.comparisonStatus) return ['Baseline', 'idle'];
  if (v.comparisonStatus === 'queued') return ['Not compared yet', 'wait'];
  if (v.comparisonStatus === 'analysing') return ['Comparing', 'wait'];
  if (v.comparisonStatus === 'failed') return ['Comparison failed', 'bad'];
  const parts = ([[v.pending, 'waiting'], [v.approved, 'approved'], [v.rejected, 'rejected'], [v.superseded, 'replaced']] as const).filter(([n]) => n).map(([n, word]) => `${n} ${word}`);
  return [parts.join(', ') || 'No differences found', v.pending ? 'wait' : v.approved ? 'good' : 'idle'];
}
