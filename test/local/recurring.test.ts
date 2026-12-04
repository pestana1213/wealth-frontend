import { describe, expect, it } from 'vitest';
import {
  occurrenceOnOrAfter,
  occurrencesThrough,
  type Schedule,
} from '@/lib/local/rules/recurring';

const schedule = (fields: Partial<Schedule>): Schedule => ({
  frequency: 'MONTHLY',
  day: 1,
  startsOn: '2024-01-01',
  endsOn: null,
  ...fields,
});

// Every occurrence from the start through `until`, as a new recurring has
// them: nextOn starts at the first one.
const dates = (fields: Partial<Schedule>, until: string) => {
  const made = schedule(fields);
  return occurrencesThrough(
    { ...made, nextOn: occurrenceOnOrAfter(made, made.startsOn) },
    until,
  );
};

describe('monthly', () => {
  it('clamps the 31st to the end of each shorter month', () => {
    expect(dates({ day: 31 }, '2024-12-31')).toEqual([
      '2024-01-31',
      '2024-02-29',
      '2024-03-31',
      '2024-04-30',
      '2024-05-31',
      '2024-06-30',
      '2024-07-31',
      '2024-08-31',
      '2024-09-30',
      '2024-10-31',
      '2024-11-30',
      '2024-12-31',
    ]);
  });

  it.each([
    ['2023', '2023-02-28'],
    ['2024', '2024-02-29'],
    ['2100', '2100-02-28'],
    ['2000', '2000-02-29'],
  ])('ends February %s on its last day', (year, last) => {
    expect(
      occurrenceOnOrAfter(
        schedule({ day: 31, startsOn: `${year}-02-01` }),
        `${year}-02-01`,
      ),
    ).toBe(last);
    expect(
      occurrenceOnOrAfter(
        schedule({ day: 30, startsOn: `${year}-02-01` }),
        `${year}-02-01`,
      ),
    ).toBe(last);
  });

  it('keeps a day every month has, and goes back to it after a short month', () => {
    expect(dates({ day: 30, startsOn: '2023-01-15' }, '2023-04-30')).toEqual([
      '2023-01-30',
      '2023-02-28',
      '2023-03-30',
      '2023-04-30',
    ]);
  });

  it('waits for the next month when the day has passed in the first', () => {
    expect(dates({ day: 10, startsOn: '2024-01-20' }, '2024-03-31')).toEqual([
      '2024-02-10',
      '2024-03-10',
    ]);
  });

  it('crosses into the next year', () => {
    expect(dates({ day: 31, startsOn: '2024-12-01' }, '2025-02-28')).toEqual([
      '2024-12-31',
      '2025-01-31',
      '2025-02-28',
    ]);
  });
});

describe('yearly', () => {
  it('takes its month from startsOn and clamps February', () => {
    expect(
      dates(
        { frequency: 'YEARLY', day: 29, startsOn: '2023-02-10' },
        '2026-12-31',
      ),
    ).toEqual(['2023-02-28', '2024-02-29', '2025-02-28', '2026-02-28']);
  });

  it('starts the next year when the day has passed in the first', () => {
    expect(
      occurrenceOnOrAfter(
        schedule({ frequency: 'YEARLY', day: 1, startsOn: '2099-03-31' }),
        '2099-03-31',
      ),
    ).toBe('2100-03-01');
  });

  it('clamps the 31st in a 30-day month', () => {
    expect(
      dates(
        { frequency: 'YEARLY', day: 31, startsOn: '2024-04-01' },
        '2025-12-31',
      ),
    ).toEqual(['2024-04-30', '2025-04-30']);
  });
});

describe('weekly', () => {
  // 2024-01-01 was a Monday.
  it.each([
    [1, '2024-01-01'],
    [2, '2024-01-02'],
    [3, '2024-01-03'],
    [6, '2024-01-06'],
    [7, '2024-01-07'],
  ])('counts day %i from Monday', (day, first) => {
    expect(
      occurrenceOnOrAfter(
        schedule({ frequency: 'WEEKLY', day, startsOn: '2024-01-01' }),
        '2024-01-01',
      ),
    ).toBe(first);
  });

  it('repeats every seven days, into the next month', () => {
    expect(
      dates(
        { frequency: 'WEEKLY', day: 1, startsOn: '2024-01-24' },
        '2024-02-12',
      ),
    ).toEqual(['2024-01-29', '2024-02-05', '2024-02-12']);
  });
});

describe('endsOn', () => {
  it('ends with an occurrence on endsOn itself', () => {
    expect(
      dates(
        { frequency: 'WEEKLY', day: 3, endsOn: '2024-01-17' },
        '2024-12-31',
      ),
    ).toEqual(['2024-01-03', '2024-01-10', '2024-01-17']);
  });

  it('gives no occurrence when the first falls after it', () => {
    expect(
      occurrenceOnOrAfter(
        schedule({ day: 31, endsOn: '2024-01-15' }),
        '2024-01-01',
      ),
    ).toBeNull();
  });
});

it('never finds an occurrence before startsOn', () => {
  expect(
    occurrenceOnOrAfter(
      schedule({ day: 5, startsOn: '2024-03-01' }),
      '2020-01-01',
    ),
  ).toBe('2024-03-05');
});
