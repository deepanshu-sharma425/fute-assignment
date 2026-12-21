import type { Metadata } from 'next';
import Link from 'next/link';
import { RunComparison, UploadForm } from '@/components/actions.tsx';
import { Revision } from '@/components/changes.tsx';
import { ModelViewer } from '@/components/model-viewer.tsx';
import { modelSpec } from '@/lib/model/spec.ts';
import { currentUser, load, when } from '@/lib/page.ts';
import { can } from '@/lib/permissions.ts';
import { getProject, listVersions, type VersionRow } from '@/lib/services/projects.ts';

export const metadata: Metadata = { title: 'Project' };

export default async function ProjectPage({ params }: PageProps<'/projects/[id]'>) {
  const user = await currentUser();
  const { id } = await params;
  const project = await load(getProject(user, id));
  const versions = can(user, 'viewUnapproved') ? await load(listVersions(user, id)) : null;
  const facts = project.facts.filter((f) => f.key !== 'project');

  return (
    <>
      <div className="stack">
        <h1>{project.name}</h1>
        <p className="muted">{facts.length ? 'The approved brief. Changes appear here only after a reviewer approves them.' : versions ? 'No brief yet. Once a designer uploads version 1, its values appear here.' : 'No approved brief yet.'}</p>
      </div>
      {facts.length ? (
        <section className="project" aria-label="Approved brief">
          <ModelViewer
            models={[{ label: 'Approved', spec: modelSpec(project.facts, project.modelConfig) }]}
            filename={`${project.name.toLowerCase().replaceAll(' ', '-')}-approved`}
            description={`3D illustration of ${project.name}. ${facts.map((f) => `${f.label}: ${f.value}`).join('. ')}.`}
          />
          <dl className="facts pad">{facts.map((f) => <div key={f.key}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
        </section>
      ) : null}
      {versions ? (
        <div className={can(user, 'uploadVersion') ? 'columns' : undefined}>
          <section className="stack">
            <h2>Versions</h2>
            {versions.length ? <ul className="sheet lines">{versions.map((v, i) => <Version key={v.id} version={v} latest={i === 0} />)}</ul>
              : <p className="muted">Nothing has been uploaded.</p>}
          </section>
          {can(user, 'uploadVersion') ? <UploadForm projectId={project.id} first={versions.length === 0} /> : null}
        </div>
      ) : null}
    </>
  );
}

function Version({ version: v, latest }: { version: VersionRow; latest: boolean }) {
  const [text, tone] = describe(v);
  const runnable = latest && v.comparisonId && (v.comparisonStatus === 'queued' || v.comparisonStatus === 'failed');
  return (
    <li className="versions">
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
