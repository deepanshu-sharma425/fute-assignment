import type { Metadata } from 'next';
import { LoginForm } from '@/components/actions.tsx';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage() {
  return (
    <main className="signin">
      <div>
        <h1>Project Change Desk</h1>
        <LoginForm />
      </div>
    </main>
  );
}
