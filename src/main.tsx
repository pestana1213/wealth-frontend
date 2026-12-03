import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Self-hosted fonts, so no request goes to a third-party origin. They are
// imported here rather than from globals.css: Tailwind's PostCSS pass drops
// the source of inlined @imports, so Vite could not resolve their font files.
// opsz.css carries the optical size axis as well as weight.
import '@fontsource-variable/bricolage-grotesque/opsz.css';
import '@fontsource-variable/instrument-sans';
import '@/app/globals.css';
import Page from '@/app/page';
import { finishLogin, LOGIN_ERROR } from '@/lib/auth';
import { t } from '@/lib/i18n';
import { replace } from '@/lib/navigate';

const root = createRoot(document.getElementById('root')!);

if (location.pathname === '/callback') {
  // Back from the identity provider's login. The code becomes a session,
  // then the app starts at / on it; a failed login is left for the welcome
  // screen. Either way the callback URL leaves the history.
  root.render(
    <div className="app">
      <div className="splash" aria-label={t().shell.signingIn}>
        <span className="brand-mark" />
      </div>
    </div>,
  );
  void finishLogin(location.href)
    .catch((error: Error) => sessionStorage.setItem(LOGIN_ERROR, error.message))
    .finally(() => replace('/'));
} else {
  root.render(
    <StrictMode>
      <Page />
    </StrictMode>,
  );
}
