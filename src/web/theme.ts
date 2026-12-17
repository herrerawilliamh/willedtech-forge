import { useEffect, useState, useSyncExternalStore } from 'react';

export type ThemePref = 'light' | 'dark' | 'system';
const KEY = 'forge.theme';
const mq = () => window.matchMedia('(prefers-color-scheme: dark)');

function readPref(): ThemePref {
  const v = localStorage.getItem(KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
}

function subscribeSystem(cb: () => void) {
  const m = mq();
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
}

/** Preferencia guardada + tema efectivo; 'system' sigue a prefers-color-scheme en vivo. */
export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(readPref);
  const systemDark = useSyncExternalStore(subscribeSystem, () => mq().matches, () => false);
  const effective: 'light' | 'dark' = pref === 'system' ? (systemDark ? 'dark' : 'light') : pref;
  useEffect(() => {
    document.documentElement.dataset.theme = effective;
    if (pref === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, pref);
  }, [pref, effective]);
  return { pref, setPref, effective };
}
