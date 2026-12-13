import { useEffect } from 'react';

// Below this, a smaller visual viewport is browser chrome, not a keyboard.
const KEYBOARD_MIN = 120;

// How much of the window's bottom the on-screen keyboard covers, when the
// WebView does not shrink the page for it (Android draws edge to edge).
export function keyboardInset(
  windowHeight: number,
  viewport: { height: number; offsetTop: number },
): number {
  const covered = Math.round(
    windowHeight - viewport.height - viewport.offsetTop,
  );
  return covered >= KEYBOARD_MIN ? covered : 0;
}

// Keeps --keyboard on the page up to date while mounted, so a sheet can sit
// above the keyboard and keep its save button in sight.
export function useKeyboardInset() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const update = () =>
      root.style.setProperty(
        '--keyboard',
        `${keyboardInset(window.innerHeight, viewport)}px`,
      );
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      root.style.removeProperty('--keyboard');
    };
  }, []);
}
