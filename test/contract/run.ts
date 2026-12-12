import { randomUUID } from 'node:crypto';
import { uuidv7 } from '@/lib/local/schema';
import type { Step, Test } from './format';

/*
 * Runs one contract test (format.ts) against a running wealth-service. The
 * users come from the Keycloak of the service's compose.yaml, as in
 * test/parity/http.test.ts.
 */

const SERVICE = process.env.WEALTH_SERVICE_URL ?? 'http://localhost:8080';
const KEYCLOAK = process.env.KEYCLOAK_URL ?? 'http://localhost:8180';
const REALM = 'wealth';
const WAIT_SECONDS = Number(process.env.CONTRACT_WAIT_SECONDS ?? 30);

async function tokenFrom(realm: string, form: Record<string, string>) {
  const response = await fetch(
    `${KEYCLOAK}/realms/${realm}/protocol/openid-connect/token`,
    { method: 'POST', body: new URLSearchParams(form) },
  );
  if (!response.ok)
    throw new Error(`Token from ${realm}: ${await response.text()}`);
  return ((await response.json()) as { access_token: string }).access_token;
}

// A Keycloak user made for one test, signed in through wealth-dev and
// registered with the service, and a way to remove it after.
export async function freshUser() {
  const admin = await tokenFrom('master', {
    grant_type: 'password',
    client_id: 'admin-cli',
    username: 'admin',
    password: 'admin',
  });
  const username = `contract-${randomUUID()}`;
  const password = randomUUID();
  const auth = { Authorization: `Bearer ${admin}` };
  const created = await fetch(`${KEYCLOAK}/admin/realms/${REALM}/users`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username,
      email: `${username}@example.com`,
      emailVerified: true,
      firstName: 'Contract',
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
  const registered = await fetch(`${SERVICE}/users/me`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!registered.ok)
    throw new Error(
      `Register: ${registered.status} ${await registered.text()}`,
    );
  const remove = async () => {
    if (location) await fetch(location, { method: 'DELETE', headers: auth });
  };
  return { token, remove };
}

type User = Awaited<ReturnType<typeof freshUser>>;

const DAY = 86_400_000;

// Today in this machine's time zone, which the service also runs in.
function today() {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

const REFERENCE = /@(today|weekday)([+-]\d+)?|@new:\w+|@\w+/g;

function referenceValue(ref: string, values: Map<string, unknown>): unknown {
  const date = /^@(today|weekday)([+-]\d+)?$/.exec(ref);
  if (date) {
    const day = new Date(today() + Number(date[2] ?? 0) * DAY);
    return date[1] === 'today'
      ? day.toISOString().slice(0, 10)
      : ((day.getUTCDay() + 6) % 7) + 1;
  }
  if (ref.startsWith('@new:')) {
    if (!values.has(ref)) values.set(ref, uuidv7());
    return values.get(ref);
  }
  if (!values.has(ref)) throw new Error(`No ${ref} was captured before`);
  return values.get(ref);
}

function resolve(value: unknown, values: Map<string, unknown>): unknown {
  if (typeof value === 'string') {
    // Matchers in `returns`, kept for `differences`.
    if (value === '@present' || /^@items:\d+$/.test(value)) return value;
    const whole = value.match(REFERENCE);
    if (whole?.length === 1 && whole[0] === value)
      return referenceValue(value, values);
    return value.replace(REFERENCE, (ref) =>
      String(referenceValue(ref, values)),
    );
  }
  if (Array.isArray(value)) return value.map((v) => resolve(v, values));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, resolve(v, values)]),
    );
  return value;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const show = (value: unknown) =>
  value === undefined ? 'nothing' : JSON.stringify(value).slice(0, 300);

// Where `actual` differs from what `returns` expects, one line per field.
// Empty when it matches.
function differences(
  actual: unknown,
  expected: unknown,
  at = 'body',
): string[] {
  if (expected === '@present')
    return actual == null
      ? [`${at}: expected a value, got ${show(actual)}`]
      : [];
  const items = typeof expected === 'string' && /^@items:(\d+)$/.exec(expected);
  if (items)
    return Array.isArray(actual) && actual.length === Number(items[1])
      ? []
      : [
          `${at}: expected a list of ${items[1]}, got ${Array.isArray(actual) ? `a list of ${actual.length}` : show(actual)}`,
        ];
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual))
      return [`${at}: expected a list, got ${show(actual)}`];
    if (actual.length !== expected.length)
      return [
        `${at}: expected a list of ${expected.length}, got a list of ${actual.length}: ${show(actual)}`,
      ];
    // Any order: each expected item takes the first unused item it matches.
    // When a single item is left, how it differs is the useful message.
    const left = [...actual];
    return expected.flatMap((item) => {
      const found = left.findIndex((c) => differences(c, item).length === 0);
      if (found >= 0) {
        left.splice(found, 1);
        return [];
      }
      return left.length === 1
        ? differences(left[0], item, `${at}[${actual.indexOf(left[0])}]`)
        : [`${at}: no item matches ${show(item)}, got ${show(actual)}`];
    });
  }
  if (isObject(expected)) {
    if (!isObject(actual))
      return [`${at}: expected an object, got ${show(actual)}`];
    return Object.entries(expected).flatMap(([key, value]) =>
      differences(actual[key], value, `${at}.${key}`),
    );
  }
  return Object.is(actual, expected)
    ? []
    : [`${at}: expected ${show(expected)}, got ${show(actual)}`];
}

function field(body: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (value, key) =>
        isObject(value) || Array.isArray(value)
          ? (value as Record<string, unknown>)[key]
          : undefined,
      body,
    );
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function send(step: Step, user: User, values: Map<string, unknown>) {
  const path = resolve(step.path, values) as string;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${user.token}`,
    ...(resolve(step.headers ?? {}, values) as Record<string, string>),
  };
  if (step.body !== undefined) headers['Content-Type'] = 'application/json';
  const started = performance.now();
  const response = await fetch(`${SERVICE}${path}`, {
    method: step.method,
    headers,
    body:
      step.body === undefined
        ? undefined
        : JSON.stringify(resolve(step.body, values)),
  });
  const text = await response.text();
  const ms = performance.now() - started;
  const body: unknown = text ? JSON.parse(text) : undefined;
  return { path, status: response.status, text, body, ms };
}

// Sends the step once and checks its answer. Throws a message that says what
// differed.
async function attempt(
  step: Step,
  label: string,
  user: User,
  values: Map<string, unknown>,
) {
  const answer = await send(step, user, values);
  const name = `${label}: ${step.method} ${answer.path}`;
  if (answer.status !== step.status)
    throw new Error(
      `${name} answered ${answer.status} instead of ${step.status}: ${answer.text.slice(0, 400)}`,
    );
  if (step.withinMs !== undefined && answer.ms > step.withinMs)
    throw new Error(
      `${name} took ${Math.round(answer.ms)} ms, over ${step.withinMs} ms`,
    );
  if (step.returns !== undefined) {
    const differ = differences(answer.body, resolve(step.returns, values));
    if (differ.length > 0)
      throw new Error(
        `${name} answered differently:\n  ${differ.join('\n  ')}`,
      );
  }
  return answer.body;
}

export async function runTest(test: Test) {
  const users: Partial<Record<'me' | 'other', User>> = {};
  const values = new Map<string, unknown>();
  try {
    users.me = await freshUser();
    for (const [index, step] of test.steps.entries()) {
      const who = step.user ?? 'me';
      const user = (users[who] ??= await freshUser());
      const label = `step ${index + 1}${step.user ? ` (${step.user} user)` : ''}`;
      if (step.waitSeconds) await sleep(step.waitSeconds * 1000);

      let body: unknown;
      if (step.eventually) {
        const deadline = Date.now() + WAIT_SECONDS * 1000;
        for (;;) {
          try {
            body = await attempt(step, label, user, values);
            break;
          } catch (error) {
            if (Date.now() > deadline)
              throw new Error(
                `Still not so after ${WAIT_SECONDS} s. ${(error as Error).message}`,
                { cause: error },
              );
            await sleep(1000);
          }
        }
      } else {
        for (let i = 0; i < (step.times ?? 1); i++)
          body = await attempt(step, label, user, values);
      }

      for (const [name, path] of Object.entries(step.capture ?? {})) {
        const value = field(body, path);
        if (value === undefined || value === null)
          throw new Error(
            `${label}: ${step.method} ${step.path} answered without "${path}", needed as @${name}`,
          );
        values.set(`@${name}`, value);
      }
    }
  } finally {
    await Promise.all(Object.values(users).map((user) => user.remove()));
  }
}
