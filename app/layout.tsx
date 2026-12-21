import './globals.css';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: {
    default: 'Project Change Desk — Brief Revision & Approval Workspace',
    template: '%s · Project Change Desk',
  },
  description:
    'Multi-tenant real-estate change control workspace: upload revised project briefs, compare changes with AI evidence, review and approve updates, and alert Marketing and Sales.',
  applicationName: 'Project Change Desk',
  openGraph: {
    title: 'Project Change Desk — Brief Revision & Approval Workspace',
    description:
      'Multi-tenant real-estate change control workspace: upload revised project briefs, compare changes with AI evidence, review and approve updates, and alert Marketing and Sales.',
    type: 'website',
  },
  robots: { index: false },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const theme = (await cookies()).get('pcd_theme')?.value;
  return (
    <html lang="en" data-scroll-behavior="smooth" data-theme={theme === 'dark' || theme === 'light' ? theme : undefined} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
