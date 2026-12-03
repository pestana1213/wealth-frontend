'use client';
import { useEffect, useState } from 'react';

export type Theme = 'system' | 'light' | 'dark';
const STORED_THEME = 'wealth:theme';

// Mirrors the inline script in the layout, which runs before first paint.
function apply(theme: Theme) {
  const root = document.documentElement;
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
  const dark =
    theme === 'dark' ||
    (theme === 'system' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);
  // shadcn components key their dark: variants off this class.
  root.classList.toggle('dark', dark);
}

function stored(): Theme {
  try {
    const value = localStorage.getItem(STORED_THEME);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>('system');
  useEffect(() => {
    const frame = requestAnimationFrame(() => setTheme(stored()));
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    apply(theme);
    if (theme !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const follow = () => apply('system');
    media.addEventListener('change', follow);
    return () => media.removeEventListener('change', follow);
  }, [theme]);
  return [
    theme,
    (next: Theme) => {
      try {
        if (next === 'system') localStorage.removeItem(STORED_THEME);
        else localStorage.setItem(STORED_THEME, next);
      } catch {
        /* Storage is a convenience only. */
      }
      setTheme(next);
    },
  ] as const;
}
