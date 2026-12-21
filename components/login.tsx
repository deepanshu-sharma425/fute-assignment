'use client';

import { useState, type CSSProperties, type ReactNode } from 'react';
import { LoginForm } from '@/components/actions.tsx';
import { ModelStage, StageProvider } from '@/components/stage.tsx';
import type { ModelSpec } from '@/lib/model/spec.ts';

export interface DemoOrg { name: string; color: string; emails: string[]; spec: ModelSpec }

/** The sign-in page. Its building and accent colour follow the chosen organisation. */
export function LoginScreen({ orgs, children }: { orgs: DemoOrg[]; children: ReactNode }) {
  const [org, setOrg] = useState(orgs[0]!);
  return (
    <main className="login" style={{ '--accent': org.color } as CSSProperties}>
      <StageProvider><ModelStage variant="backdrop" models={[{ label: '', spec: org.spec }]} filename="login" description={`An architectural model in the style of ${org.name}`} /></StageProvider>
      <div className="login-form">
        {children}
        <LoginForm orgs={orgs} org={org} onOrg={setOrg} />
      </div>
    </main>
  );
}
