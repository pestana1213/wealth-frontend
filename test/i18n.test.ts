import { describe, expect, it, vi } from 'vitest';
import { setLanguage, t } from '@/lib/i18n';
import { blankSchedule, scheduleText } from '@/lib/recurring';
import { normalizeServerUrl } from '@/lib/server';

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

describe('copy built in lib', () => {
  it('saysAScheduleInEachLanguage', () => {
    const on = (day: number) => ({ ...blankSchedule('2026-01-01'), day });
    expect(scheduleText(on(1))).toBe('Every month, on the 1st');
    expect(scheduleText(on(12))).toBe('Every month, on the 12th');
    expect(scheduleText(on(22))).toBe('Every month, on the 22nd');
    expect(scheduleText({ ...on(3), frequency: 'WEEKLY' })).toBe(
      'Every week, on Wednesdays',
    );
    setLanguage('pt');
    expect(scheduleText(on(1))).toBe('Todos os meses, ao dia 1');
    expect(scheduleText({ ...on(6), frequency: 'WEEKLY' })).toBe(
      'Todas as semanas, ao sábado',
    );
  });
  it('throwsErrorsInTheCurrentLanguage', () => {
    expect(() => normalizeServerUrl('')).toThrow('Invalid server address.');
    setLanguage('pt');
    expect(() => normalizeServerUrl('')).toThrow(
      'Endereço do servidor inválido.',
    );
  });
});
