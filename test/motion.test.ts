import { describe, expect, it } from 'vitest';
import {
  dragOffset,
  flickVelocity,
  sheetRelease,
  tabDirection,
} from '@/lib/motion';

const order = ['inicio', 'contas', 'finalidades', 'historico'];

describe('tabDirection', () => {
  it('pointsRightForATabFurtherAlong', () => {
    expect(tabDirection(order, 'inicio', 'finalidades')).toBe(1);
  });
  it('pointsLeftForATabFurtherBack', () => {
    expect(tabDirection(order, 'historico', 'contas')).toBe(-1);
  });
  it('staysStillOnTheSameTab', () => {
    expect(tabDirection(order, 'contas', 'contas')).toBe(0);
  });
  it('staysStillForATabItDoesNotKnow', () => {
    expect(tabDirection(order, 'nowhere', 'contas')).toBe(0);
  });
});

describe('dragOffset', () => {
  it('followsTheFingerDown', () => {
    expect(dragOffset(120)).toBe(120);
  });
  it('resistsUpwardsAndNeverGoesFar', () => {
    expect(dragOffset(-10)).toBeLessThan(0);
    expect(dragOffset(-10)).toBeGreaterThan(-10);
    expect(dragOffset(-1000)).toBeGreaterThanOrEqual(-16);
  });
});

describe('flickVelocity', () => {
  it('measuresTheLastStretchOfTheDrag', () => {
    const samples = [
      { y: 0, t: 0 },
      { y: 10, t: 200 },
      { y: 40, t: 260 },
      { y: 70, t: 300 },
    ];
    // Only the samples within the last 100 ms count: 60 px in 100 ms.
    expect(flickVelocity(samples, 300)).toBeCloseTo(0.6);
  });
  it('isZeroWhenTheFingerRested', () => {
    const samples = [
      { y: 0, t: 0 },
      { y: 80, t: 50 },
    ];
    expect(flickVelocity(samples, 400)).toBe(0);
  });
  it('isZeroWithOneSample', () => {
    expect(flickVelocity([{ y: 5, t: 10 }], 10)).toBe(0);
  });
});

describe('sheetRelease', () => {
  const height = 600;
  it('springsBackAfterAShortSlowDrag', () => {
    expect(sheetRelease({ dy: 60, velocity: 0.1, height })).toBe('stay');
  });
  it('closesPastTheDistance', () => {
    expect(sheetRelease({ dy: 150, velocity: 0, height })).toBe('close');
  });
  it('usesAThirdOfAShortSheetAsTheDistance', () => {
    expect(sheetRelease({ dy: 90, velocity: 0, height: 240 })).toBe('close');
    expect(sheetRelease({ dy: 70, velocity: 0, height: 240 })).toBe('stay');
  });
  it('closesOnAFastFlickDown', () => {
    expect(sheetRelease({ dy: 30, velocity: 0.8, height })).toBe('close');
  });
  it('ignoresAFlickThatBarelyMoved', () => {
    expect(sheetRelease({ dy: 4, velocity: 2, height })).toBe('stay');
  });
  it('staysWhenFlickedBackUpEvenPastTheDistance', () => {
    expect(sheetRelease({ dy: 200, velocity: -0.6, height })).toBe('stay');
  });
});
