import { Preferences } from '@capacitor/preferences';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  chooseServer,
  parseMode,
  resolveMode,
  saveMode,
  storedMode,
} from '@/lib/mode';

beforeEach(async () => {
  localStorage.clear();
  await Preferences.clear();
});

describe('parseMode', () => {
  it('readsBothModes', () => {
    expect(parseMode('{"kind":"local"}')).toEqual({ kind: 'local' });
    expect(parseMode('{"kind":"server","url":"https://w.example"}')).toEqual({
      kind: 'server',
      url: 'https://w.example',
    });
  });
  it('dropsWhatItDoesNotKnow', () => {
    expect(parseMode('{"kind":"local","extra":1}')).toEqual({ kind: 'local' });
  });
  it.each([
    null,
    '',
    'local',
    '{',
    'null',
    '"local"',
    '{"kind":"cloud"}',
    '{"kind":"server"}',
    '{"kind":"server","url":3}',
  ])('refuses %j', (text) => {
    expect(parseMode(text)).toBeNull();
  });
});

describe('resolveMode', () => {
  it('asksOnAFreshInstall', async () => {
    expect(await resolveMode()).toBeNull();
    expect(storedMode()).toBeNull();
  });
  it('keepsTheChoiceMade', async () => {
    saveMode({ kind: 'local' });
    localStorage.setItem('wealth:server', 'https://w.example');
    expect(await resolveMode()).toEqual({ kind: 'local' });
  });
  it('keepsAnInstallWithASavedServerOnIt', async () => {
    localStorage.setItem('wealth:server', 'https://w.example');
    const mode = { kind: 'server', url: 'https://w.example' };
    expect(await resolveMode()).toEqual(mode);
    expect(storedMode()).toEqual(mode);
  });
  it('keepsAnInstallWithAnAddressFromAnOlderBuildOnIt', async () => {
    localStorage.setItem('wealth:apiUrl', 'https://old.example/');
    expect(await resolveMode()).toEqual({
      kind: 'server',
      url: 'https://old.example',
    });
  });
  it('keepsAnInstallWithOnlyASessionOnIt', async () => {
    // The build's default address, never typed, with a session for it.
    import.meta.env.VITE_DEFAULT_SERVER_URL = 'https://default.example';
    try {
      await Preferences.set({
        key: 'wealth:session',
        value: JSON.stringify({
          server: 'https://default.example',
          issuer: 'https://id.example',
          accessToken: 'a',
          expiresAt: Date.now() + 60_000,
        }),
      });
      expect(await resolveMode()).toEqual({
        kind: 'server',
        url: 'https://default.example',
      });
    } finally {
      delete import.meta.env.VITE_DEFAULT_SERVER_URL;
    }
  });
  it('asksWhenOnlyTheBuildNamesAServer', async () => {
    import.meta.env.VITE_DEFAULT_SERVER_URL = 'https://default.example';
    try {
      expect(await resolveMode()).toBeNull();
    } finally {
      delete import.meta.env.VITE_DEFAULT_SERVER_URL;
    }
  });
});

describe('chooseServer', () => {
  it('savesTheAddressAndTheModeTogether', async () => {
    saveMode({ kind: 'local' });
    await chooseServer('w.example/');
    expect(localStorage.getItem('wealth:server')).toBe('https://w.example');
    expect(storedMode()).toEqual({ kind: 'server', url: 'https://w.example' });
  });
  it('leavesTheModeAloneForABadAddress', async () => {
    saveMode({ kind: 'local' });
    await expect(chooseServer('http://w.example')).rejects.toThrow(/https/);
    expect(storedMode()).toEqual({ kind: 'local' });
  });
});
