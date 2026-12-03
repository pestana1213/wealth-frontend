// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The container's start-up check (nginx/require-csp-connect-src.sh).
const SCRIPT = fileURLToPath(
  new URL('../nginx/require-csp-connect-src.sh', import.meta.url),
);

function check(value?: string) {
  const env = { PATH: process.env.PATH ?? '/usr/bin:/bin' } as Record<
    string,
    string
  >;
  if (value !== undefined) env.CSP_CONNECT_SRC = value;
  const run = spawnSync('sh', [SCRIPT], { env, encoding: 'utf8' });
  return { status: run.status, stderr: run.stderr };
}

describe('require-csp-connect-src.sh', () => {
  it('refuses to start when CSP_CONNECT_SRC is unset or blank', () => {
    for (const value of [undefined, '', '   ']) {
      const run = check(value);
      expect(run.status).toBe(1);
      expect(run.stderr).toContain('CSP_CONNECT_SRC is not set');
    }
  });

  it('accepts origins separated by spaces', () => {
    expect(check('http://localhost:8080 http://localhost:8180').status).toBe(0);
    expect(
      check('https://*.example.com https://id.example.com:8443').status,
    ).toBe(0);
  });

  it('refuses what could break out of the header or the directive', () => {
    for (const value of [
      'https://a.example; script-src *',
      'https://a.example" always; add_header X "y',
      'https://a.example,https://b.example',
      'https://a.example\nhttps://b.example',
      'https://$host',
    ])
      expect(check(value).status, value).toBe(1);
  });
});
