import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { YearCard, YearScreen } from '@/components/year';
import { day, money } from '@/lib/format';
import { t } from '@/lib/i18n';
import { isNative } from '@/lib/platform';
import type { YearFlow } from '@/lib/store/types';
import type { Wealth } from '@/lib/use-wealth';

// The Year screen, its card and its image, over a fake Wealth.

vi.mock('@/lib/platform', () => ({
  isNative: vi.fn(() => false),
  pushAvailable: () => false,
}));
const writeFile = vi.hoisted(() => vi.fn(async () => ({ uri: 'file:///y' })));
const shareSheet = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Filesystem: { writeFile },
}));
vi.mock('@capacitor/share', () => ({ Share: { share: shareSheet } }));

const flow = (extra: Partial<YearFlow> = {}): YearFlow => ({
  year: 2026,
  from: '2026-01-01',
  to: '2026-12-31',
  income: [{ category: 'OTHER', amount: 2000 }],
  expenses: [{ category: 'HOUSE', amount: 500 }],
  invested: [{ accountId: 'a2', amount: 1000 }],
  saved: 500,
  marketGain: 120.5,
  firstValuedHere: [],
  ...extra,
});

let host: HTMLDivElement;
let root: Root;
const go = vi.fn();
const open = vi.fn();
const pickYear = vi.fn();
const setError = vi.fn();

const wealth = (shown: YearFlow | null, extra: Partial<Wealth> = {}) =>
  ({
    data: {
      accounts: [
        { id: 'a1', name: 'Everyday' },
        { id: 'a2', name: 'Broker' },
      ],
    },
    summary: { valued: true },
    years: [2026],
    year: 2026,
    yearView: { year: 2026, flow: shown },
    yearError: '',
    pickYear,
    completed: [],
    completedError: '',
    loaded: { year: true, completed: true },
    want: () => () => {},
    setError,
    reload: vi.fn(),
    ...extra,
  }) as unknown as Wealth;

const show = (shown: YearFlow | null, extra?: Partial<Wealth>) =>
  act(async () =>
    root.render(<YearScreen w={wealth(shown, extra)} open={open} go={go} />),
  );
const button = (text: string) =>
  [...host.querySelectorAll('button')].find(
    (item) => item.textContent?.trim() === text,
  );
const press = (text: string) => act(async () => button(text)!.click());
const chartTexts = () =>
  [...host.querySelectorAll('.flow-chart text')].map(
    (item) => item.textContent,
  );
const rows = (side: 'from' | 'to') =>
  [
    ...host.querySelectorAll(`[aria-labelledby="year-${side}"] .year-list li`),
  ].map((item) => item.textContent);

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.mocked(isNative).mockReturnValue(false);
});

describe('the Year screen', () => {
  it('drawsTheFlowAndListsTheSameFigures', async () => {
    await show(flow());
    expect(host.querySelector('h1')!.textContent).toBe('2026');
    expect(chartTexts()).toEqual(
      expect.arrayContaining(['Broker', money(1000), 'Total', money(2000)]),
    );
    expect(rows('from')).toEqual([`Other${money(2000)}`]);
    expect(rows('to')).toEqual([
      `Housing${money(500)}`,
      `Broker${money(1000)}`,
      `${t().year.saved}${money(500)}`,
    ]);
    const figures = host.querySelector('.totals')!.textContent;
    expect(figures).toContain(`${t().year.savingsRate}75%`);
    expect(figures).toContain('€120.50');
    expect(host.querySelector('.year-period')).toBeNull();
    expect(host.querySelector('.totals-note')).toBeNull();
  });

  it('drawsNegativeEntriesAsMoneyThatCameFromThere', async () => {
    await show(
      flow({
        income: [{ category: 'CAR', amount: -50 }],
        expenses: [{ category: 'HOUSE', amount: -100 }],
        invested: [{ accountId: 'a2', amount: -250 }],
        saved: 300,
      }),
    );
    expect(rows('from')).toEqual([
      `${t().year.refund('Housing')}${money(100)}`,
      `${t().year.fromAccount('Broker')}${money(250)}`,
    ]);
    expect(rows('to')).toEqual([
      `${t().year.undone('Car')}${money(50)}`,
      `${t().year.saved}${money(300)}`,
    ]);
    expect(host.querySelector('.totals')!.textContent).not.toContain(
      t().year.savingsRate,
    );
    // With no income, the shares are of the total.
    await press(t().year.percentages);
    expect(host.querySelector('.year-basis')!.textContent).toBe(
      t().year.ofTotal,
    );
    expect(rows('from')[1]).toContain('71.4%');
  });

  const transport = (extra: Partial<YearFlow> = {}) =>
    flow({
      expenses: [
        { category: 'FUEL', amount: 250.25 },
        { category: 'GROCERIES', amount: 149.75 },
        { category: 'CAR', amount: 100 },
      ],
      ...extra,
    });
  const groups = () => [
    ...host.querySelectorAll<SVGElement>('.flow-chart [role="button"]'),
  ];
  const click = (element: Element) =>
    act(async () => {
      element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

  it('opensAGroupIntoItsCategoriesAndClosesItAgain', async () => {
    await show(transport());
    expect(host.textContent).toContain(t().year.tapGroup);
    expect(chartTexts()).toEqual(
      expect.arrayContaining(['Transport', money(350.25), 'Groceries']),
    );
    expect(chartTexts()).not.toContain('Fuel');
    // Groceries is the only food: nothing to tap.
    expect(groups().map((item) => item.getAttribute('aria-label'))).toEqual([
      `${t().year.openGroup('Transport')}: ${money(350.25)}`,
    ]);
    await click(groups()[0]);
    expect(chartTexts()).toEqual(
      expect.arrayContaining(['Fuel', money(250.25), 'Car', money(100)]),
    );
    expect(chartTexts()).not.toContain('Transport');
    expect(host.querySelector('.year-group b')!.textContent).toBe(
      `Transport: ${money(350.25)}`,
    );
    await press(t().year.allGroups);
    expect(chartTexts()).toContain('Transport');
  });

  it('opensAGroupFromTheKeyboardAndFromItsBand', async () => {
    await show(transport());
    await act(async () => {
      groups()[0].dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });
    expect(chartTexts()).toContain('Fuel');
    await press(t().year.allGroups);
    await click(host.querySelector('.flow-chart path.flow-group')!);
    expect(chartTexts()).toContain('Fuel');
  });

  it('listsEachGroupWithItsCategoriesUnderIt', async () => {
    await show(transport());
    const list = host.querySelector('[aria-labelledby="year-to"] .year-list')!;
    const top = [...list.children].map(
      (item) => item.firstElementChild!.textContent,
    );
    expect(top).toEqual([
      `Transport${money(350.25)}`,
      `Groceries${money(149.75)}`,
      `Broker${money(1000)}`,
      `${t().year.saved}${money(500)}`,
    ]);
    expect(
      [...list.children[0].querySelectorAll('ul li')].map(
        (item) => item.textContent,
      ),
    ).toEqual([`Fuel${money(250.25)}`, `Car${money(100)}`]);
  });

  it('switchesTheChartAndListsToPercentagesOfTheIncome', async () => {
    await show(flow());
    await press(t().year.percentages);
    expect(chartTexts()).toContain('50%');
    expect(chartTexts()).toContain('100%');
    expect(
      [...chartTexts(), ...rows('from'), ...rows('to')].join(),
    ).not.toMatch(/€|2,?000|500/);
  });

  it('picksAYearOnlyWhenThereIsMoreThanOne', async () => {
    await show(flow());
    expect(host.querySelector('.chips')).toBeNull();
    await show(flow(), { years: [2026, 2025] });
    await press('2025');
    expect(pickYear).toHaveBeenCalledWith(2025);
    // The year before stays, dimmed, until the one picked arrives.
    await show(flow(), { years: [2026, 2025], year: 2025 });
    expect(host.querySelector('h1')!.textContent).toBe('2025');
    expect(host.querySelector('.year-body')!.getAttribute('aria-busy')).toBe(
      'true',
    );
  });

  it('saysWhatCountsInThePeriodAndTheGain', async () => {
    await show(flow({ from: '2026-03-12', firstValuedHere: ['a2'] }));
    expect(host.querySelector('.year-period')!.textContent).toBe(
      t().year.period(day('2026-03-12'), day('2026-12-31')),
    );
    expect(host.querySelector('.totals-note')!.textContent).toBe(
      t().year.firstValued('Broker', 2026, 1),
    );
  });

  it('listsTheGoalsAchievedThatYear', async () => {
    const goal = { bucketName: 'Bike', goalAmount: 500, spentAmount: 450 };
    await show(flow(), {
      completed: [
        { ...goal, id: 'g1', completedOn: '2026-12-31' },
        { ...goal, id: 'g2', completedOn: '2027-01-01' },
      ] as Wealth['completed'],
    });
    const goals = host.querySelectorAll<HTMLElement>('.card-row');
    expect(goals).toHaveLength(1);
    await act(async () => goals[0].click());
    expect(open).toHaveBeenCalledWith({ kind: 'achievement', id: 'g1' });
  });

  it('waitsThenSaysWhenThereIsNothing', async () => {
    const none = { years: [], year: undefined, yearView: null };
    await show(null, {
      ...none,
      loaded: { year: false } as Wealth['loaded'],
    });
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(host.querySelector('.empty')).toBeNull();
    await show(null, none);
    expect(host.querySelector('.empty')!.textContent).toContain(
      t().year.emptyTitle,
    );
  });

  it('saysWhyItFailedAndOffersToTryAgain', async () => {
    const reload = vi.fn();
    await show(null, {
      yearView: null,
      yearError: 'The database is closed',
      reload,
    });
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(
      'The database is closed',
    );
    expect(host.querySelector('.empty')).toBeNull();
    await press(t().common.retry);
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('the card on Home', () => {
  const onSeen = vi.fn();
  const card = (years: number[], prominent: boolean, seen = 0) =>
    act(async () =>
      root.render(
        <YearCard
          w={wealth(null, { years })}
          go={go}
          prominent={prominent}
          seen={seen}
          onSeen={onSeen}
        />,
      ),
    );

  it('isProminentInJanuaryAndAboutLastYear', async () => {
    vi.useFakeTimers({
      now: new Date('2027-01-15T12:00:00'),
      toFake: ['Date'],
    });
    await card([2027, 2026], true);
    expect(host.textContent).toContain(t().year.yours(2026));
    await press(t().year.see);
    expect(pickYear).toHaveBeenCalledWith(2026);
    expect(go).toHaveBeenCalledWith('inicio', 'ano');
    expect(onSeen).toHaveBeenCalledWith(2026);
    await card([2027, 2026], false);
    expect(host.textContent).toBe('');
  });

  it('isARowInJanuaryOnceSeenAndProminentAgainTheNextYear', async () => {
    vi.useFakeTimers({
      now: new Date('2027-01-15T12:00:00'),
      toFake: ['Date'],
    });
    await card([2027, 2026], true, 2026);
    expect(host.textContent).toBe('');
    await card([2027, 2026], false, 2026);
    expect(host.querySelector('.nudge')!.textContent).toContain(
      t().year.yours(2026),
    );
    vi.setSystemTime(new Date('2028-01-02T12:00:00'));
    await card([2028, 2027, 2026], true, 2026);
    expect(host.textContent).toContain(t().year.yours(2027));
  });

  it('isARowForTheRestOfTheYearAndNothingWithoutData', async () => {
    vi.useFakeTimers({
      now: new Date('2027-02-01T12:00:00'),
      toFake: ['Date'],
    });
    await card([2027, 2026], true);
    expect(host.textContent).toBe('');
    await card([2027, 2026], false);
    expect(host.querySelector('.nudge')!.textContent).toContain(
      t().year.yours(2027),
    );
    await card([], false);
    expect(host.textContent).toBe('');
  });
});

describe('the shared image', () => {
  // jsdom has no canvas: this one only keeps what is written on it.
  function fakeCanvas() {
    const written: string[] = [];
    const context = new Proxy(
      { fillText: (text: string) => written.push(text) } as Record<
        string,
        unknown
      >,
      { get: (target, name: string) => target[name] ?? (() => undefined) },
    );
    vi.stubGlobal('Path2D', class {});
    const { prototype } = HTMLCanvasElement;
    vi.spyOn(prototype, 'getContext').mockReturnValue(context as never);
    vi.spyOn(prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AAAA',
    );
    vi.spyOn(prototype, 'toBlob').mockImplementation((done) =>
      done(new Blob(['png'])),
    );
    return written;
  }

  it('downloadsTheChartWithItsTitleAndYear', async () => {
    const written = fakeCanvas();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:year');
    await show(flow({ from: '2026-03-12' }));
    await press(t().year.share);
    await vi.waitFor(() => expect(click).toHaveBeenCalledOnce());
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe(
      'wealth-2026.png',
    );
    expect(written.slice(0, 3)).toEqual([
      '2026',
      t().year.chartTitle,
      t().year.period(day('2026-03-12'), day('2026-12-31')),
    ]);
    expect(written).toContain(money(1000));
  });

  it('showsTheOpenGroupAsTheScreenDoes', async () => {
    const written = fakeCanvas();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:year');
    await show(
      flow({
        expenses: [
          { category: 'CAR', amount: 100 },
          { category: 'FUEL', amount: 400 },
        ],
      }),
    );
    await act(async () => {
      host
        .querySelector('.flow-chart [role="button"]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const shown = chartTexts();
    await press(t().year.share);
    await vi.waitFor(() => expect(click).toHaveBeenCalledOnce());
    expect(written).toContain(`Transport: ${money(500)}`);
    expect(written).toEqual(expect.arrayContaining(shown));
    expect(shown).toContain('Fuel');
  });

  it('hasNoAmountInPercentages', async () => {
    const written = fakeCanvas();
    vi.mocked(isNative).mockReturnValue(true);
    await show(flow());
    await press(t().year.percentages);
    await press(t().year.share);
    await vi.waitFor(() => expect(shareSheet).toHaveBeenCalledOnce());
    expect(written).toContain(t().year.ofIncome);
    expect(written).toContain('50%');
    expect(written.join()).not.toMatch(/€|2,?000|500/);
    expect(writeFile).toHaveBeenCalledWith({
      path: 'wealth-2026.png',
      directory: 'CACHE',
      data: 'AAAA',
    });
  });

  it('takesAClosedShareSheetAsNoErrorAndReportsTheRest', async () => {
    fakeCanvas();
    vi.mocked(isNative).mockReturnValue(true);
    await show(flow());
    shareSheet.mockRejectedValueOnce(new Error('Share canceled'));
    await press(t().year.share);
    await vi.waitFor(() => expect(button(t().year.share)).toBeDefined());
    expect(setError.mock.calls).toEqual([['']]);
    shareSheet.mockRejectedValueOnce(new Error('No room left'));
    await press(t().year.share);
    await vi.waitFor(() =>
      expect(setError).toHaveBeenLastCalledWith('No room left'),
    );
  });
});
