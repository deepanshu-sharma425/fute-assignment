'use client';

import { usePathname } from 'next/navigation';
import { ViewTransition, type ReactNode } from 'react';

/** Fades one page into the next. Browsers without view transitions simply switch. */
export function PageTransition({ children }: { children: ReactNode }) {
  return <ViewTransition key={usePathname()} enter="page" exit="page" default="none">{children}</ViewTransition>;
}
