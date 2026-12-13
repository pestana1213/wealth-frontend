import { render } from './render';
import { describe, expect, it } from 'vitest';
import { BucketRow } from '@/components/parts';

const bucket = (goals: { id: string; goalAmount: number }[]) => ({
  id: 'b1',
  name: 'Trip',
  currentAmount: 250,
  goals: goals.map((goal) => ({ ...goal, goalObjective: null })),
});

describe('BucketRow', () => {
  it('showsTheBucketColourInsteadOfAnEmptyRingWithoutAGoal', () => {
    const { container } = render(
      <BucketRow bucket={bucket([])} color="red" onOpen={() => {}} />,
    );
    expect(container.querySelector('.progress-ring')).toBeNull();
    const swatch = container.querySelector<HTMLElement>('.bucket-swatch');
    expect(swatch).not.toBeNull();
    expect(swatch!.style.getPropertyValue('--c')).toBe('red');
  });
  it('showsTheProgressRingWithAGoal', () => {
    const { container } = render(
      <BucketRow
        bucket={bucket([{ id: 'g1', goalAmount: 1000 }])}
        color="red"
        onOpen={() => {}}
      />,
    );
    expect(container.querySelector('.bucket-swatch')).toBeNull();
    expect(container.querySelector('.progress-ring')?.textContent).toBe('25');
  });
});
