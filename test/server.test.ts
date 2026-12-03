import { beforeEach, describe, expect, it } from 'vitest';
import { normalizeServerUrl, serverUrl, setServerUrl } from '@/lib/server';
import { readSession } from '@/lib/native-auth';
import { Preferences } from '@capacitor/preferences';

beforeEach(async () => {
  localStorage.clear();
  await Preferences.clear();
});

describe('normalizeServerUrl', () => {
  it('trims and strips the trailing slash', () => {
    expect(normalizeServerUrl(' https://w.example/ ')).toBe('https://w.example');
  });
  it('adds https when there is no scheme', () => {
    expect(normalizeServerUrl('w.example')).toBe('https://w.example');
  });
  it('allows http for localhost and 127.0.0.1', () => {
    expect(normalizeServerUrl('http://localhost:8080/')).toBe('http://localhost:8080');
    expect(normalizeServerUrl('http://127.0.0.1:8080')).toBe('http://127.0.0.1:8080');
  });
  it('refuses http elsewhere', () => {
    expect(() => normalizeServerUrl('http://w.example')).toThrow(/https/);
  });
  it('refuses what is not a URL', () => {
    expect(() => normalizeServerUrl('::')).toThrow();
  });
});

describe('setServerUrl', () => {
  it('stores the normalized address', async () => {
    await setServerUrl('w.example/');
    expect(serverUrl()).toBe('https://w.example');
  });
  it('changingTheServerForgetsTheSession', async () => {
    await setServerUrl('https://one.example');
    await Preferences.set({
      key: 'wealth:session',
      value: JSON.stringify({ accessToken: 'a', expiresAt: Date.now() + 1e6 }),
    });
    await setServerUrl('https://one.example');
    expect(await readSession()).not.toBeNull();
    await setServerUrl('https://other.example');
    expect(await readSession()).toBeNull();
  });
  it('migrates the old stored address once', () => {
    localStorage.setItem('wealth:apiUrl', 'https://old.example');
    expect(serverUrl()).toBe('https://old.example');
    expect(localStorage.getItem('wealth:apiUrl')).toBeNull();
    expect(serverUrl()).toBe('https://old.example');
  });
});
