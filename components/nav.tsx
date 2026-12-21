'use client';

import Link, { useLinkStatus } from 'next/link';
import { usePathname } from 'next/navigation';

/** The line under the current page. It slides between links, and pulses under a link while its page loads. */
function Line({ current }: { current: boolean }) {
  const { pending } = useLinkStatus();
  return current || pending ? <span className={current ? 'line' : 'line pending'} aria-hidden="true" /> : null;
}

export function Nav({ items }: { items: { href: string; label: string; count?: number }[] }) {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Main">
      {items.map(({ href, label, count }) => {
        const current = path === href || path.startsWith(`${href}/`);
        return (
          <Link key={href} href={href} aria-current={current ? 'page' : undefined}>
            {label}
            {count ? <span className="count">{count}</span> : null}
            <Line current={current} />
          </Link>
        );
      })}
    </nav>
  );
}
