import type { Metadata } from 'next';
import { LoginScreen, type DemoOrg } from '@/components/login.tsx';
import { ThemeToggle } from '@/components/theme.tsx';
import alpha from '@/config/organisations/alpha.json';
import beta from '@/config/organisations/beta.json';
import { modelSpec, type ModelSpec } from '@/lib/model/spec.ts';

export const metadata: Metadata = { title: 'Sign in' };

// Only made-up addresses are listed. ".example" is reserved, so a real client's staff can never appear here.
// Each building uses the organisation's layout but none of its project values, because nobody is signed in yet.
const orgs: DemoOrg[] = [alpha, beta].map((org) => ({
  name: org.name,
  color: org.accentColor,
  emails: org.users.map((u) => u.email).filter((email) => email.endsWith('.example')),
  spec: { ...modelSpec([], org.projects[0]!.model as Pick<ModelSpec, 'form' | 'trees'>), clubhouseSqm: 1000 },
}));

export default function LoginPage() {
  return (
    <LoginScreen orgs={orgs}>
      <ThemeToggle />
      <div className="stack">
        <h1>Project Change Desk</h1>
        <p className="muted">Upload revised project briefs, verify AI-detected changes, and notify Marketing and Sales on approval.</p>
      </div>
    </LoginScreen>
  );
}
