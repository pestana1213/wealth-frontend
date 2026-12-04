import { randomUUID } from 'node:crypto';
import { describe, it } from 'vitest';
import { ApiError, type Problem, type request } from '@/lib/api';
import { createHttpStore } from '@/lib/store/http';
import { runScenario, type Scenario } from './run';

/*
 * Every scenario against a running wealth-service, through HttpStore. Only
 * `npm run test:parity` runs it (vitest --mode parity); it needs the service
 * and the Keycloak of its compose.yaml. Each scenario signs in as a new user.
 */

const SERVICE = process.env.WEALTH_SERVICE_URL ?? 'http://localhost:8080';
const KEYCLOAK = process.env.KEYCLOAK_URL ?? 'http://localhost:8180';
const REALM = 'wealth';

const scenarios = Object.values(
  import.meta.glob<Scenario>('../scenarios/*.json', {
    eager: true,
    import: 'default',
  }),
);

async function tokenFrom(realm: string, form: Record<string, string>) {
  const response = await fetch(
    `${KEYCLOAK}/realms/${realm}/protocol/openid-connect/token`,
    { method: 'POST', body: new URLSearchParams(form) },
  );
  if (!response.ok)
    throw new Error(`Token from ${realm}: ${await response.text()}`);
  return ((await response.json()) as { access_token: string }).access_token;
}

// A Keycloak user made for one scenario, signed in through wealth-dev (the
// realm's client with direct access grants), and a way to remove it after.
async function freshUser() {
  const admin = await tokenFrom('master', {
    grant_type: 'password',
    client_id: 'admin-cli',
    username: 'admin',
    password: 'admin',
  });
  const username = `parity-${randomUUID()}`;
  const password = randomUUID();
  const users = `${KEYCLOAK}/admin/realms/${REALM}/users`;
  const auth = { Authorization: `Bearer ${admin}` };
  const created = await fetch(users, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username,
      email: `${username}@example.com`,
      emailVerified: true,
      firstName: 'Parity',
      lastName: 'Test',
      enabled: true,
      credentials: [{ type: 'password', value: password, temporary: false }],
    }),
  });
  if (!created.ok) throw new Error(`Create user: ${await created.text()}`);
  const location = created.headers.get('Location');
  const token = await tokenFrom(REALM, {
    grant_type: 'password',
    client_id: 'wealth-dev',
    username,
    password,
    // Registering reads the profile from userinfo, which needs openid.
    scope: 'openid',
  });
  const remove = async () => {
    if (location) await fetch(location, { method: 'DELETE', headers: auth });
  };
  return { token, remove };
}

// lib/api's request, with a fixed token and server instead of the app's
// session: same JSON, same ApiError on a refusal.
function sendAs(token: string): typeof request {
  return async <T>(path: string, body?: object, method?: string) => {
    const authorization = { Authorization: `Bearer ${token}` };
    const response = await fetch(
      `${SERVICE}${path}`,
      body
        ? {
            method,
            headers: { ...authorization, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        : { method, headers: authorization },
    );
    const text = await response.text();
    if (!response.ok)
      throw new ApiError(
        response.status,
        text ? (JSON.parse(text) as Problem) : {},
      );
    return (text ? JSON.parse(text) : undefined) as T;
  };
}

// The date in the time zone the service runs in, which is this machine's.
function today() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

describe.skipIf(import.meta.env.MODE !== 'parity')('parity: HttpStore', () => {
  for (const scenario of scenarios) {
    if (scenario.localOnly) {
      it.skip(`${scenario.name} (local only: ${scenario.localOnly})`);
      continue;
    }
    it.concurrent(
      scenario.name,
      async () => {
        const user = await freshUser();
        try {
          await runScenario(scenario, {
            store: createHttpStore(sendAs(user.token)),
            today: today(),
          });
        } finally {
          await user.remove();
        }
      },
      60_000,
    );
  }
});
