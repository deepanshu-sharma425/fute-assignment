import type { Metadata } from 'next';
import { LoginForm } from '@/components/actions.tsx';
import { ModelStage, StageProvider } from '@/components/stage.tsx';
import { ThemeToggle } from '@/components/theme.tsx';
import { modelSpec } from '@/lib/model/spec.ts';

export const metadata: Metadata = { title: 'Sign in' };

// A plain building with no project's values, because nobody is signed in yet.
const backdrop = { ...modelSpec([], { form: 'towers' }), clubhouseSqm: 1000 };

export default function LoginPage() {
  return (
    <main className="login">
      <StageProvider><ModelStage variant="backdrop" models={[{ label: '', spec: backdrop }]} filename="login" description="An architectural model of a building being assembled" /></StageProvider>
      <div className="login-form">
        <ThemeToggle />
        <h1>Project Change Desk</h1>
        <LoginForm />
      </div>
    </main>
  );
}
