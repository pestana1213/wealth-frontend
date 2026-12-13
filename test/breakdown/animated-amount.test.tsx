import { act } from 'react';
import { render } from './render';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnimatedAmount } from '@/components/animated-amount';

const frames: FrameRequestCallback[] = [];
const flush = (now: number) =>
  act(() => {
    for (const frame of frames.splice(0)) frame(now);
  });

describe('AnimatedAmount', () => {
  beforeEach(() => {
    frames.length = 0;
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
      frames.push(frame);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.spyOn(performance, 'now').mockReturnValue(0);
    window.matchMedia = vi.fn().mockReturnValue({ matches: false });
  });
  afterEach(() => vi.restoreAllMocks());

  it('showsTheValueOnFirstPaintWithoutCountingFromZero', () => {
    const { container } = render(<AnimatedAmount value={1000} />);
    flush(100);
    expect(container.textContent).toContain('1,000');
  });
  it('countsToANewValue', () => {
    const { container, rerender } = render(<AnimatedAmount value={1000} />);
    flush(0);
    rerender(<AnimatedAmount value={2000} />);
    flush(100);
    expect(container.textContent).not.toContain('2,000');
    flush(5000);
    expect(container.textContent).toContain('2,000');
  });
  it('jumpsStraightThereWhenMotionIsReduced', () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    const { container, rerender } = render(<AnimatedAmount value={1000} />);
    rerender(<AnimatedAmount value={2000} />);
    flush(1);
    expect(container.textContent).toContain('2,000');
  });
});
