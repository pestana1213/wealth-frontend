import { OUTSIDE } from '@/lib/movement';

// The sides a person used last, so the form can offer them first. Outside is
// left out: the picker always lists it first anyway.
const STORED = 'wealth:recent-sides';
const KEEP = 3;
type Role = 'from' | 'to';
type Stored = Partial<Record<Role, string[]>>;

export const remember = (list: string[], key: string): string[] =>
  key === OUTSIDE
    ? list
    : [key, ...list.filter((item) => item !== key)].slice(0, KEEP);

function read(): Stored {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORED) ?? '{}');
    return value && typeof value === 'object' ? (value as Stored) : {};
  } catch {
    return {};
  }
}

// The last used sides for one role that still exist.
export function recentSides(role: Role, exists: Set<string>): string[] {
  const list = read()[role];
  return Array.isArray(list) ? list.filter((key) => exists.has(key)) : [];
}

export function rememberSides(from: string, to: string) {
  const stored = read();
  const next: Stored = {
    from: remember(Array.isArray(stored.from) ? stored.from : [], from),
    to: remember(Array.isArray(stored.to) ? stored.to : [], to),
  };
  try {
    localStorage.setItem(STORED, JSON.stringify(next));
  } catch {
    // Private mode or a full disk: the order is only a convenience.
  }
}
