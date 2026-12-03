# Security Policy

## Reporting a vulnerability

Please do not open a public issue for security problems.

Report them privately through GitHub: the repository's **Security** tab →
**Report a vulnerability** (`<link to this repository>/security/advisories/new`).

Include what you found, how to reproduce it, and the impact you expect. You
should get a first reply within a week. Once a fix is available, the advisory
will be published with credit to you unless you prefer otherwise.

## Supported versions

Only the latest commit on `main` is supported.

## How the app handles sign-in

- The app signs in with OpenID Connect, authorization code flow with PKCE,
  through the public client the server publishes at `GET /client-config`. It
  has no client secret.
- On the web, the session (access token, refresh token and ID token) is kept
  in the browser's `localStorage` for this origin. The web asks for no
  `offline_access`: its refresh token lives only as long as the identity
  provider's session. Providers that issue a refresh token only with
  `offline_access` give the web none, so there a web session ends when its
  access token expires and the person signs in again. Anything that can run script on this origin could read
  the tokens, which is why the Content-Security-Policy below allows no inline
  or third-party script.
- On Android, the session is kept in the app's private storage, with backups
  off, and the refresh token is an offline token.
- A session is bound to the server it was opened for: changing the server
  address signs out first, so a token is never sent to another server.
- Signing out revokes the refresh token and ends the identity provider's
  session. If the server has meanwhile moved to another identity provider,
  nothing is sent to the new one: the session is only dropped locally.
- The server address and the identity provider must use `https`; `http` is
  accepted only for `localhost` and `127.0.0.1`.

## Deployment notes

The Docker image (nginx) sends on every response:

```
Content-Security-Policy: default-src 'self'; script-src 'self';
  style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:;
  connect-src 'self' <CSP_CONNECT_SRC>; frame-ancestors 'none';
  base-uri 'self'; form-action 'self'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
```

What it covers:

- **Scripts** only from this origin: no inline script, no `eval`, no
  third-party script. Styles allow `'unsafe-inline'` for the style attributes
  React sets; style sheets and fonts still come only from this origin.
- **Requests** (`fetch`) only to this origin and to `CSP_CONNECT_SRC`, which
  should list exactly your wealth-service and identity provider origins. The
  container refuses to start when it is unset, and refuses values that are not
  plain origins.
- **Framing** is refused (`frame-ancestors 'none'`), against clickjacking.
- **Base URL and form targets** stay on this origin.
- `Referrer-Policy: no-referrer` keeps the callback URL, with its one-time
  code, out of `Referer` headers.

What it does not cover: the identity provider's login pages (they are served
by the provider, with its own headers), the server's API, and TLS. Serve the
app over `https` behind a reverse proxy, and set `CORS_ALLOWED_ORIGINS` on the
server to the app's origin only.

The service worker caches only the app's own files (the page, scripts, styles,
fonts and icons). It caches no API response and no token: requests to the
server and the identity provider pass through it to the network untouched.
