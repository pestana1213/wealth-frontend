import { describe, expect, it, vi } from 'vitest';
import { setLanguage, t } from '@/lib/i18n';

describe('language', () => {
  it('isEnglishUnlessPortugueseWasChosen', async () => {
    localStorage.setItem('wealth:language', 'fr');
    vi.resetModules();
    const fresh = await import('@/lib/i18n');
    expect(fresh.locale()).toBe('en-GB');
    expect(document.documentElement.lang).toBe('en-GB');
  });
  it('startsInPortugueseWhenStored', async () => {
    localStorage.setItem('wealth:language', 'pt');
    vi.resetModules();
    const fresh = await import('@/lib/i18n');
    expect(fresh.t().history.today).toBe('Hoje');
    expect(document.documentElement.lang).toBe('pt-PT');
  });
  it('switchesTheCopyAndRemembersTheChoice', () => {
    expect(t().history.today).toBe('Today');
    setLanguage('pt');
    expect(t().history.today).toBe('Hoje');
    expect(document.documentElement.lang).toBe('pt-PT');
    expect(localStorage.getItem('wealth:language')).toBe('pt');
  });
});
