'use client';

import { useSyncExternalStore } from 'react';

const EVENT = 'pcd-theme';
const system = () => matchMedia('(prefers-color-scheme: dark)');

function subscribe(update: () => void) {
  const media = system();
  media.addEventListener('change', update);
  addEventListener(EVENT, update);
  return () => {
    media.removeEventListener('change', update);
    removeEventListener(EVENT, update);
  };
}
const isDark = () => (document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : system().matches);

/** True in dark mode, whether chosen here or by the device. The 3D model uses it to switch between day and dusk. */
export const useDark = () => useSyncExternalStore(subscribe, isDark, () => false);

export function ThemeToggle() {
  const dark = useDark();
  const toggle = () => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    document.cookie = `pcd_theme=${next}; path=/; max-age=31536000; samesite=lax`; // read by the server, so pages load in the right colours
    dispatchEvent(new Event(EVENT));
  };
  return (
    <button type="button" className="theme" aria-label="Dark mode" aria-pressed={dark} title={dark ? 'Switch to light mode' : 'Switch to dark mode'} onClick={toggle}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <mask id="moon"><rect width="24" height="24" fill="#fff" /><circle className="bite" cx="26" cy="4" r="7" fill="#000" /></mask>
        <circle className="disc" cx="12" cy="12" r="5" mask="url(#moon)" />
        <path className="rays" d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
      </svg>
    </button>
  );
}
