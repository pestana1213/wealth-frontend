# wealth frontend

The web and Android client for
[wealth-service](<link to wealth-service repository>): accounts, purposes
(buckets) and savings goals in one place. The interface is in English,
with Portuguese available from a switch in Settings and on the sign-in screen.

It is a React + TypeScript single-page app built with Vite. The same static
build is served on the web as an installable PWA and packaged for Android with
Capacitor.

## Two modes

The first launch asks where to keep the data, and Settings can switch later.
Switching never deletes the data kept on the device.

- **On this device**: the data stays in SQLite in the browser or on the
  phone, with no server and no sign-in. In a browser one tab at a time holds
  the data; another tab offers to take over.
- **On my server**: the app talks to a wealth-service you run, and you sign
  in through that server's identity provider. An install from before the
  choice existed keeps its server.

## How the app works

The screenshots below come from the Android app, using made-up data for one household: three accounts, six buckets, three months of history and three recurring transactions. [docs/screenshots](docs/screenshots/README.md) explains how to make them again.

### First launch

The app asks where to keep the data, then explains accounts, buckets, recurring transactions and the + button in a short introduction. That introduction can be skipped, and Settings shows it again.

<table>
<tr><td width="33%"><img src="docs/screenshots/choose-mode.jpg" alt="The first screen: on this device or on my server" width="260"></td><td width="33%"><img src="docs/screenshots/intro.jpg" alt="An introduction page about buckets" width="260"></td><td width="33%"><img src="docs/screenshots/settings.jpg" alt="Settings: appearance, language, help, reminders" width="260"></td></tr>
<tr><td><b>Choose where the data lives.</b> On this device needs no account.</td><td><b>A short introduction</b>, five pages.</td><td><b>Settings</b>: theme, language, reminders, data and backups.</td></tr>
</table>

### Home

Home shows your net worth, including what your investments are worth today, and how much of it is in buckets. Below that are quick actions, recurring transactions waiting for you to confirm, a nudge when money has no bucket, your buckets, upcoming recurring transactions and recent movements.

<table>
<tr><td width="33%"><img src="docs/screenshots/home.jpg" alt="Home with net worth, quick actions and a recurring transaction to confirm" width="260"></td><td width="33%"><img src="docs/screenshots/home-below.jpg" alt="Home further down: buckets, upcoming recurring, recent transactions" width="260"></td><td width="33%"><img src="docs/screenshots/dark-home.jpg" alt="Home in dark mode" width="260"></td></tr>
<tr><td><b>Net worth</b>, with the gain in the market and a bar of buckets. Gym is due and waits for Confirm or Skip.</td><td><b>Further down</b>: buckets, what repeats next, the latest movements.</td><td><b>Dark mode</b> follows the system or a choice in Settings.</td></tr>
</table>

### Accounts and buckets

An account is where the money is: a bank, a broker, a piggy bank. A bucket is what the money is for. Each account splits its balance into buckets, and what is left is unallocated. A bucket can have goals with an amount and a date.

<table>
<tr><td width="33%"><img src="docs/screenshots/accounts.jpg" alt="Accounts tab" width="260"></td><td width="33%"><img src="docs/screenshots/account-investments.jpg" alt="An investment account with its market value over time" width="260"></td><td width="33%"><img src="docs/screenshots/buckets.jpg" alt="Buckets tab" width="260"></td></tr>
<tr><td><b>Accounts</b>: the total, each account and its buckets.</td><td><b>An investment account</b> records what it is worth, so the app shows the gain on what you put in.</td><td><b>Buckets</b>: what the money is for, grouped by account.</td></tr>
</table>
<table>
<tr><td width="33%"><img src="docs/screenshots/bucket-goal.jpg" alt="A bucket with a goal: 46% of 4,500 euros by September 2027" width="260"></td><td width="33%"><img src="docs/screenshots/dark-buckets.jpg" alt="Buckets in dark mode" width="260"></td><td width="33%"><img src="docs/screenshots/recurring.jpg" alt="Recurring transactions list" width="260"></td></tr>
<tr><td><b>A bucket with a goal</b>: how far along it is and what is left.</td><td><b>The same in dark mode.</b></td><td><b>Recurring</b>: what repeats each month. Automatic ones record themselves; the rest wait for you to confirm.</td></tr>
</table>

A value you record for an investment account can say what it is made of: shares, funds, bonds, crypto, cash and so on, each with its own value. What you leave out shows as not broken down. The next value starts from the same assets, and a past value can be corrected.

Portfolio, in the Accounts tab, puts every investment account together: the market value, the unrealised profit, the cash, a chart by asset, the three largest and the full list. It can show percentages instead of amounts, and be shared as an image, which the app draws on the device.

### Recording money

Everything starts with +. You type the amount and choose where it comes from and where it goes. The app works out whether that is income, an expense, a transfer or an allocation, and says what will happen before you save.

<table>
<tr><td width="33%"><img src="docs/screenshots/new.jpg" alt="The + menu: income, expense, transfer, allocate, and create account, bucket, goal, recurring" width="260"></td><td width="33%"><img src="docs/screenshots/expense-amount.jpg" alt="Typing an expense of 42.80 euros" width="260"></td><td width="33%"><img src="docs/screenshots/expense-ready.jpg" alt="The expense ready to save, from Everyday to outside" width="260"></td></tr>
<tr><td><b>The + menu</b>: record a movement or create something.</td><td><b>The amount first</b>, grouped as you type.</td><td><b>From and to</b>, then what will happen.</td></tr>
</table>
<table>
<tr><td width="33%"><img src="docs/screenshots/expense-saved.jpg" alt="Expense of 42.80 euros recorded" width="260"></td><td width="33%"><img src="docs/screenshots/history.jpg" alt="History with day headers and month totals" width="260"></td><td width="33%"><img src="docs/screenshots/import-backup.jpg" alt="Importing a backup: what it holds before it replaces anything" width="260"></td></tr>
<tr><td><b>Saved</b>: the app says what it recorded.</td><td><b>History</b>: each day with its net, month totals, search and filters.</td><td><b>Backups</b>: one file to export and import. Before an import replaces anything, the app shows what the file holds.</td></tr>
</table>

## Running against a self-hosted wealth-service

1. Run wealth-service as its README describes (_Quickstart_). For this app it
   needs two things:
   - `CORS_ALLOWED_ORIGINS` set to the origin the app is served from, for
     example `http://localhost:3000` in development or
     `https://wealth.example.com` in production. Without it the browser blocks
     every request to the API.
   - A public OpenID Connect client that uses PKCE, set in
     `OIDC_PUBLIC_CLIENT_ID`. The server publishes it, with its issuer, at
     `GET /client-config`, and the app reads it from there each time it starts,
     so a change there shows after a reload. The local Keycloak
     in the service's `compose.yaml` already has one, `wealth-web`, with a
     user `dev` / `dev`. With another provider, create the client with:
     - redirect URIs `<app origin>/callback` (web) and
       `com.joaonogueira.wealth:/callback` (Android);
     - post-logout redirect URIs `<app origin>/` and
       `com.joaonogueira.wealth:/logout`;
     - the app origin as an allowed web origin (CORS), since the browser calls
       the provider's discovery, token, userinfo and revocation endpoints
       itself.
2. Open the app, type the server address (for example `http://localhost:8080`)
   and press **Entrar**. You sign in on the provider's page and come back to
   the app.

The server address must use `https`; `http` is accepted only for `localhost`
and `127.0.0.1`. The same goes for the identity provider the server names.

## Development

Requirements: Node.js 22.13 or later.

```bash
npm install
npm run dev        # http://localhost:3000
```

| Command             | What it does                                                  |
| ------------------- | ------------------------------------------------------------- |
| `npm run dev`       | Dev server on port 3000                                       |
| `npm test`          | Unit tests (Vitest)                                           |
| `npm run typecheck` | TypeScript                                                    |
| `npm run lint`      | oxlint                                                        |
| `npm run build`     | Static build in `dist/`, with the service worker `dist/sw.js` |

`npm run test:parity` runs the scenarios in `test/scenarios`, the rules
local mode must follow, against a real wealth-service. Start Postgres
and Keycloak with the service's `compose.yaml` (`docker compose up -d`) and the
service itself (`./mvnw spring-boot:run`), then run it. Each scenario signs in
as a new Keycloak user. `WEALTH_SERVICE_URL` (default `http://localhost:8080`)
and `KEYCLOAK_URL` (default `http://localhost:8180`) point it elsewhere.

`npm run test:contract` runs `test/contract`: the HTTP contract that
wealth-service must meet for server mode to work offline (plan 3, items
S1–S5): ids made by the app, explicit dates for replayed actions, versions on
edits, `GET /v1/snapshot` with `X-Device-Id`, and the AUTO job; S6, goals
marked as spent, with photos; S12, a movement's category changed after it was
recorded; and S13, the assets an investment account is made of, with edits of
its values. Each file `s1-…ts`, `s2-…ts` and so on lists requests and the
answers they must get, and `format.ts` explains how to read them. Tests marked
"as today" check what the deployed app relied on before the contract. To run
them against your own branch of the service, start Postgres and Keycloak with
its `compose.yaml` (`docker compose up -d`), run the branch
(`./mvnw spring-boot:run`), and set `WEALTH_SERVICE_URL` and `KEYCLOAK_URL` as
for parity. The S5 tests wait up to `CONTRACT_WAIT_SECONDS` (default 30) for
the AUTO job, so start the service with the job's schedule shortened to every
few seconds (the setting S5 adds, for example
`RECURRING_AUTO_CRON='*/5 * * * * *'`). CI does not run them.

Optional build-time settings live in `.env` (see `.env.example`):
`VITE_DEFAULT_SERVER_URL` pre-fills the server address on first launch.

## Self-hosting with Docker

The image builds the app and serves `dist/` with nginx on port 8080:

```bash
docker build -t wealth-frontend .
docker run --rm -p 3000:8080 \
  -e CSP_CONNECT_SRC="https://wealth.example.com https://id.example.com" \
  wealth-frontend
```

`CSP_CONNECT_SRC` is required: the container refuses to start without it. Set
it to the origins the app talks to, separated by spaces: your wealth-service
and your identity provider (the origin of its issuer). It becomes the
`connect-src` of the Content-Security-Policy, so the browser blocks requests to
any other origin. Never put `*` (or a bare `https:`) in it: that would let a
script injected into the page send the tokens anywhere. For the local setup of
the service's Quickstart:

```bash
docker run --rm -p 3000:8080 \
  -e CSP_CONNECT_SRC="http://localhost:8080 http://localhost:8180" \
  wealth-frontend
```

Put the container behind a reverse proxy that terminates TLS. Every response
carries the Content-Security-Policy, `X-Content-Type-Options: nosniff` and
`Referrer-Policy: no-referrer`. Hashed files under `/assets/` are cached for a
year; the page, `/sw.js` and the other files are revalidated on every load, so
a new image is picked up on the next reload. Any path that is not a file, such
as `/callback`, serves the app.

## Installing and offline use

On the web the app can be installed from the browser: it ships a web manifest
and a service worker. The service worker caches only the app's own files, so
the app opens without a network. Requests to wealth-service and the identity
provider always go to the network, and the worker stores no data and no
tokens. Each build has its own cache, and the previous one is deleted when the
new version activates.

## Android

Requirements: Android Studio, with its JDK and Android SDK.

```bash
npm run build:android   # vite build, then copy dist/ into the Android project
npm run android         # the same, then open the project in Android Studio
```

Every CI run builds the APK and attaches it to the run as an artifact,
`wealth-android-<run number>`, kept for 30 days. Download it from the run's
page under Actions, or with
`gh run download <run id> -n wealth-android-<run number>`.

Each CI build is a debug APK signed with a key made on that run. Android
installs an update only over an app signed with the same key, so moving from
one CI build to another needs an uninstall, which deletes the data on the phone.

The Android app signs in through the system browser (a Custom Tab) and comes
back on `com.joaonogueira.wealth:/callback`. Its requests go through
Capacitor's native HTTP, so the server needs no CORS for it. Push
notifications stay off unless the build sets `VITE_PUSH_ENABLED=1` and
`android/app/google-services.json` exists.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
