import type { Metadata } from 'next';
import Link from 'next/link';
import { Revision } from '@/components/changes.tsx';
import { currentUser, load, when } from '@/lib/page.ts';
import { getVersion } from '@/lib/services/projects.ts';

export const metadata: Metadata = { title: 'Stored version' };

export default async function VersionPage({ params }: PageProps<'/versions/[id]'>) {
  const version = await load(getVersion(await currentUser(), (await params).id));
  return (
    <>
      <div className="stack">
        <p><Link href={`/projects/${version.projectId}`}>{version.projectName}</Link></p>
        <h1 className="row file"><Revision no={version.versionNo} />{version.filename}</h1>
        <p className="muted">Uploaded by {version.uploadedBy}, {when(version.uploadedAt)}. Stored versions cannot be edited.</p>
      </div>
      <section className="sheet pad stack">
        <h2>Text used for comparison</h2>
        <p className="brief">{version.text}</p>
        <p><a href={`/api/versions/${version.id}/original`}>Download the original file</a></p>
      </section>
    </>
  );
}
