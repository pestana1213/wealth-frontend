import { useSyncExternalStore } from 'react';
import { en } from '@/lib/i18n/en';
import { pt } from '@/lib/i18n/pt';

export type Language = 'en' | 'pt';
export type Messages = typeof en;

// Every language the app speaks. Labels stay in their own language: a person
// who cannot read the current one must still find theirs.
const LANGUAGES: Record<
  Language,
  { label: string; locale: string; messages: Messages }
> = {
  en: { label: 'English', locale: 'en-GB', messages: en },
  pt: { label: 'Português', locale: 'pt-PT', messages: pt },
};

export const languages = (Object.keys(LANGUAGES) as Language[]).map(
  (value) => ({ value, label: LANGUAGES[value].label }),
);

const STORED_LANGUAGE = 'wealth:language';

function stored(): Language | null {
  try {
    const value = localStorage.getItem(STORED_LANGUAGE);
    return value === 'en' || value === 'pt' ? value : null;
  } catch {
    return null;
  }
}

// Until the person picks one, the app speaks the device's language.
const device = (): Language =>
  navigator.language.toLowerCase().startsWith('pt') ? 'pt' : 'en';

let current: Language = stored() ?? device();
const listeners = new Set<() => void>();
document.documentElement.lang = LANGUAGES[current].locale;

// Read at render or call time, never kept: the language can change at any
// moment and everything on screen follows it.
export const t = (): Messages => LANGUAGES[current].messages;
export const locale = () => LANGUAGES[current].locale;

export function setLanguage(next: Language) {
  try {
    localStorage.setItem(STORED_LANGUAGE, next);
  } catch {
    /* Storage is a convenience only. */
  }
  document.documentElement.lang = LANGUAGES[next].locale;
  if (next === current) return;
  current = next;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const snapshot = () => current;

// The root calls this, so a change of language renders the whole tree again.
export function useLanguage() {
  return [useSyncExternalStore(subscribe, snapshot), setLanguage] as const;
}
