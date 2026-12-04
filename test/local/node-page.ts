// LocalStore throws lib/api's ApiError, and lib/i18n sets the page's language
// as it loads. node:sqlite needs vitest's node environment, which has no page:
// import this first to give lib/i18n the one property it touches.
if (typeof document === 'undefined')
  Object.assign(globalThis, { document: { documentElement: {} } });
