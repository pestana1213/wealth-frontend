// Applies the saved theme before first paint so the page never flashes.
// A file rather than an inline script, so the CSP needs no 'unsafe-inline'.
try {
  const t = localStorage.getItem('wealth:theme');
  const r = document.documentElement;
  if (t === 'light' || t === 'dark') r.dataset.theme = t;
  if (
    t === 'dark' ||
    (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  )
    r.classList.add('dark');
} catch {
  /* Storage may be blocked; the system theme applies. */
}
