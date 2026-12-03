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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
);
