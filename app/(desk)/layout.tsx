import type { CSSProperties, ReactNode } from 'react';
import { SignOut } from '@/components/actions.tsx';
import { ThemeToggle } from '@/components/theme.tsx';
import { Nav } from '@/components/nav.tsx';
import { PageTransition } from '@/components/page-transition.tsx';
import { currentUser } from '@/lib/page.ts';
import { can } from '@/lib/permissions.ts';
import { countUnread } from '@/lib/services/alerts.ts';
import { listOpenComparisons } from '@/lib/services/changes.ts';
import { getOrganisation } from '@/lib/services/projects.ts';

export default async function DeskLayout({ children }: { children: ReactNode }) {
  const user = await currentUser();
  const seesDrafts = can(user, 'viewUnapproved');
  const [org, unread, open] = await Promise.all([getOrganisation(user), countUnread(user), seesDrafts ? listOpenComparisons(user) : []]);
  return (
    <div className="desk" style={{ '--accent': org.accentColor } as CSSProperties}>
      <header className="bar">
        <div className="bar-inner">
          <span className="org">{org.name}</span>
          <Nav items={[
            { href: '/projects', label: 'Projects' },
            ...(seesDrafts ? [{ href: '/review', label: 'Review', count: open.length }] : []),
            { href: '/changes', label: 'Approved changes' },
            { href: '/alerts', label: 'Alerts', count: unread },
          ]} />
          <div className="who small"><span className="name">{user.name}</span><SignOut /><ThemeToggle /></div>
        </div>
      </header>
      <main className="main"><PageTransition>{children}</PageTransition></main>
    </div>
  );
}
