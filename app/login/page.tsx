import type { Metadata } from 'next';
import { LoginForm } from '@/components/actions.tsx';
import { ModelStage, StageProvider } from '@/components/stage.tsx';
import { ThemeToggle } from '@/components/theme.tsx';
import alpha from '@/config/organisations/alpha.json';
import beta from '@/config/organisations/beta.json';
import { modelSpec } from '@/lib/model/spec.ts';

export const metadata: Metadata = { title: 'Sign in' };

// A plain building with no project's values, because nobody is signed in yet.
const backdrop = { ...modelSpec([], { form: 'towers' }), clubhouseSqm: 1000 };

// Only made-up addresses are listed. ".example" is reserved, so a real client's staff can never appear here.
const demoAccounts = [alpha, beta].map((org) => ({
  name: org.name,
  color: org.accentColor,
  emails: org.users.map((u) => u.email).filter((email) => email.endsWith('.example')),
}));

export default function LoginPage() {
  return (
    <main className="login">
      <StageProvider><ModelStage variant="backdrop" models={[{ label: '', spec: backdrop }]} filename="login" description="An architectural model of a building being assembled" /></StageProvider>
      <div className="login-form">
        <ThemeToggle />
        <div className="stack">
          <h1>Project Change Desk</h1>
          <p className="muted">Upload revised project briefs, verify AI-detected changes, and notify Marketing and Sales on approval.</p>
        </div>
        <LoginForm accounts={demoAccounts} />
      </div>
    </main>
  );
}
