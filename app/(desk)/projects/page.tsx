import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/page.ts';
import { listProjects } from '@/lib/services/projects.ts';

export const metadata: Metadata = { title: 'Projects' };

export default async function ProjectsPage() {
  const projects = await listProjects(await currentUser());
  if (projects.length === 1) redirect(`/projects/${projects[0]!.id}`);
  return (
    <>
      <h1>Projects</h1>
      {projects.length ? (
        <ul className="sheet lines">
          {projects.map((p) => (
            <li key={p.id}>
              <h2><Link href={`/projects/${p.id}`}>{p.name}</Link></h2>
              <p className="muted">{p.facts.length ? p.facts.filter((f) => f.key !== 'project').map((f) => f.value).join(', ') : 'No brief uploaded yet'}</p>
            </li>
          ))}
        </ul>
      ) : <p>Your organisation has no projects yet. An administrator adds them during onboarding.</p>}
    </>
  );
}
