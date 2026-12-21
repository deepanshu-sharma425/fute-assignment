import type { Metadata } from 'next';
import Link from 'next/link';
import { Revision } from '@/components/changes.tsx';
import { ModelStage, StageProvider } from '@/components/stage.tsx';
import { parseFacts } from '@/lib/brief.ts';
import { modelSpec } from '@/lib/model/spec.ts';
import { currentUser, load, when } from '@/lib/page.ts';
import { getVersion } from '@/lib/services/projects.ts';

export const metadata: Metadata = { title: 'Stored version' };

export default async function VersionPage({ params }: PageProps<'/versions/[id]'>) {
  const version = await load(getVersion(await currentUser(), (await params).id));
  const facts = parseFacts(version.text);
  return (
    <>
      <div className="stack">
        <p><Link href={`/projects/${version.projectId}`}>{version.projectName}</Link></p>
        <h1 className="row file"><Revision no={version.versionNo} />{version.filename}</h1>
        <p className="muted">Uploaded by {version.uploadedBy}, {when(version.uploadedAt)}. Stored versions cannot be edited.</p>
      </div>
      {facts.length ? (
        <StageProvider>
          <div className="version-model">
            <ModelStage
              variant="panel"
              models={[{ label: `Version ${version.versionNo}`, spec: modelSpec(facts, version.modelConfig) }]}
              filename={`${version.projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-v${version.versionNo}`}
              description={`3D illustration of version ${version.versionNo}. ${facts.map((f) => `${f.label}: ${f.value}`).join('. ')}.`}
            />
            <p className="muted small">Illustration of version {version.versionNo} as it was uploaded, whether or not its changes were approved.</p>
          </div>
        </StageProvider>
      ) : null}
      <section className="sheet pad stack">
        <h2>Text used for comparison</h2>
        <p className="brief">{version.text}</p>
        <p><a href={`/api/versions/${version.id}/original`}>Download the original file</a></p>
      </section>
    </>
  );
}
