# Contributing

Thanks for taking the time to contribute. Issues and pull requests are welcome.

## Before you start

For anything larger than a small fix, open an issue first so we can agree on
the approach before you spend time on it. The app follows the ledger rules of
wealth-service (see its README); changes that work around them belong in the
service, not here.

## Requirements

- Node.js 22.13 or later
- For the Android app: Android Studio, with its JDK and Android SDK
- To try the app end to end: a running wealth-service (see the `README.md`)

## Build and test

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

CI runs the same commands. The unit tests run in jsdom and need no server.

## Running locally

See *Running against a self-hosted wealth-service* and *Development* in the
`README.md`.

## Code style

- TypeScript in strict mode; no `any`.
- Format with `npm run format` (oxfmt).
- The interface is in Portuguese (Portugal); code, comments and docs are in
  English.
- No inline `<script>` in `index.html` and no runtime request to a third-party
  origin (fonts are bundled): the Content-Security-Policy only allows this
  origin, the server and the identity provider.
- Data goes through the `WealthStore` in `lib/store`; components do not call
  `fetch` directly.
- Tokens are handled only in `lib/auth.ts`.

## Pull requests

- Keep each pull request focused on one change.
- Add or update tests for any behaviour you change.
- Make sure lint, typecheck, tests and the build pass.
- Update the `README.md` when you change how the app is built, configured or
  deployed.

## License

By contributing, you agree that your contributions are licensed under the
[MIT License](LICENSE).
