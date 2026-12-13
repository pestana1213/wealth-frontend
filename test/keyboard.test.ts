import { expect, it } from 'vitest';
import { keyboardInset } from '@/lib/keyboard';

it('isZeroWhenTheViewportFillsTheWindow', () => {
  expect(keyboardInset(800, { height: 800, offsetTop: 0 })).toBe(0);
});
it('isTheHeightTheKeyboardCovers', () => {
  expect(keyboardInset(800, { height: 480, offsetTop: 0 })).toBe(320);
  // A scrolled visual viewport still covers the same keyboard.
  expect(keyboardInset(800, { height: 480, offsetTop: 40 })).toBe(280);
});
it('ignoresSmallGapsLikeABrowserBar', () => {
  expect(keyboardInset(800, { height: 740, offsetTop: 0 })).toBe(0);
});
