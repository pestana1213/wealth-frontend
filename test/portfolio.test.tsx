import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortfolioCard, PortfolioScreen } from '@/components/portfolio';
import { day, money } from '@/lib/format';
import { t } from '@/lib/i18n';
import type { Account, Asset, Valuation } from '@/lib/types';
import type { Wealth } from '@/lib/use-wealth';

// The Portfolio screen, its way in and its image, over a fake Wealth.

const account = (id: string, name: string, more: Partial<Account> = {}) =>
  ({
    id,
    name,
    type: 'INVESTMENT',
    currentAmount: 1000,
    marketValue: 1,
    buckets: [],
    ...more,
  }) as unknown as Account;
const valuation = (
  accountId: string,
  value: number,
  valuedAt: string,
  lines: [string, number][] = [],
): Valuation => ({
  id: `${accountId}-${valuedAt}`,
  accountId,
  value,
  invested: 1000,
  valuedAt,
  lines: lines.map(([assetId, part]) => ({ assetId, value: part })),
});
const assets: Asset[] = [
  { id: 'world', name: 'World index', assetClass: 'FUND' },
  { id: 'cash', name: 'Uninvested', assetClass: 'CASH' },
  ...Array.from({ length: 6 }, (_, index) => ({
    id: `s${index}`,
    name: `Share ${index}`,
    assetClass: 'STOCK' as const,
  })),
];
const two = {
  accounts: [account('a1', 'Broker'), account('a2', 'Bank fund')],
  valuations: {
    a1: [
      valuation('a1', 1300.1, '2026-12-01', [
        ['world', 800.05],
        ['cash', 100.02],
      ]),
      valuation('a1', 7777, '2026-06-01', [['s0', 7777]]),
    ],
    a2: [valuation('a2', 1000, '2026-11-02', [['world', 500]])],
  },
};

let host: HTMLDivElement;
let root: Root;
const go = vi.fn();
const open = vi.fn();
const setError = vi.fn();

type Data = { accounts: Account[]; valuations: Record<string, Valuation[]> };
const wealth = ({ accounts, valuations }: Data, extra: Partial<Wealth> = {}) =>
  ({
    data: { accounts },
    valuations,
    valuationsError: '',
    assets,
    assetsError: '',
    loaded: { valuations: true, assets: true },
    want: () => () => {},
    setError,
    reload: vi.fn(),
    ...extra,
  }) as unknown as Wealth;
const show = (data: Data, extra?: Partial<Wealth>) =>
  act(async () =>
    root.render(
      <PortfolioScreen w={wealth(data, extra)} open={open} go={go} />,
    ),
  );
const button = (text: string) =>
  [...host.querySelectorAll('button')].find(
    (item) => item.textContent?.trim() === text,
  );
const press = (text: string) => act(async () => button(text)!.click());
const list = (title: string) =>
  [...host.querySelectorAll(`section[aria-label="${title}"] li`)].map(
    (item) => item.textContent,
  );
const figures = () =>
  [...host.querySelectorAll('.totals > div')].map((item) => item.textContent);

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
});

describe('the Portfolio screen', () => {
  it('addsUpEveryAccountsLatestValueAndListsWhatItIsMadeOf', async () => {
    await show(two);
    expect(figures()).toEqual([
      `Market value${money(2300.1)}`,
      `Unrealised profit+ ${money(300.1)}+15%`,
      `Cash${money(100.02)}4.3%`,
    ]);
    expect(host.querySelector('.year-period')!.textContent).toBe(
      t().portfolio.oldestValue(day('2026-11-02')),
    );
    expect(list(t().portfolio.all)).toEqual([
      `World indexFund or ETF${money(1300.05)}`,
      `UninvestedCash${money(100.02)}`,
      `Not broken down${money(900.03)}`,
    ]);
    expect(host.querySelector('.year-total')!.textContent).toBe(money(2300.1));
    // Two assets need no top three.
    expect(host.querySelectorAll('section[aria-label]')).toHaveLength(1);
    expect(host.textContent).not.toContain('Share 0');
  });

  const many = {
    accounts: [account('a1', 'Broker')],
    valuations: {
      a1: [
        valuation('a1', 1000, '2026-12-01', [
          ['world', 400],
          ['cash', 200],
          ['s0', 150],
          ['s1', 100],
          ['s2', 80],
          ['s3', 40],
          ['s4', 30],
        ]),
      ],
    },
  };

  it('ranksTheTopThreeAndFoldsTheSmallestInTheChart', async () => {
    await show(many);
    expect(list(t().portfolio.topThree)).toEqual([
      `1World indexFund or ETF${money(400)}40%`,
      `2UninvestedCash${money(200)}20%`,
      `3Share 0Shares${money(150)}15%`,
    ]);
    expect(
      [...host.querySelectorAll('.legend li')].map((item) => item.textContent),
    ).toEqual([
      'World index40%',
      'Uninvested20%',
      'Share 015%',
      'Share 110%',
      'Share 28%',
      'Others7%',
    ]);
    expect(list(t().portfolio.all)).toHaveLength(7);
  });

  it('namesTheSliceTouched', async () => {
    await show(two);
    const middle = () => host.querySelector('.donut')!.textContent;
    expect(middle()).toBe(`Market value${money(2300.1)}`);
    const slice = host.querySelectorAll('.donut g')[1];
    const click = () =>
      act(async () => {
        slice.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
    await click();
    expect(middle()).toBe(`Uninvested${money(100.02)}`);
    await click();
    expect(middle()).toBe(`Market value${money(2300.1)}`);
  });

  it('keepsTheSliceUnderTheMouseWhenItIsClicked', async () => {
    await show(two);
    const slice = host.querySelectorAll('.donut g')[1];
    const mouse = (type: string) =>
      act(async () => {
        const event = new MouseEvent(type, { bubbles: true });
        Object.defineProperty(event, 'pointerType', { value: 'mouse' });
        slice.dispatchEvent(event);
      });
    await mouse('pointerover');
    await mouse('click');
    expect(host.querySelector('.donut')!.textContent).toBe(
      `Uninvested${money(100.02)}`,
    );
  });

  it('opensAnAssetFromTheList', async () => {
    await show(two);
    const row = host.querySelector<HTMLButtonElement>('.holding-list button')!;
    await act(async () => row.click());
    expect(open).toHaveBeenCalledWith({ kind: 'asset', id: 'world' });
  });

  it('hidesEveryAmountInPercentages', async () => {
    await show(two);
    await press(t().year.percentages);
    expect(figures()).toEqual(['Unrealised profit+15%', 'Cash4.3%']);
    expect(list(t().portfolio.all)).toEqual([
      'World indexFund or ETF56.5%',
      'UninvestedCash4.3%',
      'Not broken down39.1%',
    ]);
    expect(host.textContent).not.toMatch(/€|2,?300|1,?300|900|100\.02/);
  });

  it('saysSoWhenAnAccountHasNoValue', async () => {
    await show({
      accounts: [...two.accounts, account('a3', 'New', { marketValue: null })],
      valuations: two.valuations,
    });
    expect(host.querySelector('.totals-note')!.textContent).toBe(
      t().portfolio.unvalued('New', 1),
    );
  });
});

describe('with nothing to show yet', () => {
  const empty = () => host.querySelector('.empty')!.textContent;

  it('asksForAnInvestmentAccount', async () => {
    await show({
      accounts: [account('a', 'Bank', { type: 'SAVINGS', marketValue: null })],
      valuations: {},
    });
    expect(empty()).toContain(t().portfolio.noAccountsTitle);
    await press(t().common.addAccount);
    expect(open).toHaveBeenCalledWith({ kind: 'new-account' });
  });

  it('asksForAFirstValue', async () => {
    await show({
      accounts: [account('a1', 'Broker', { marketValue: null })],
      valuations: {},
    });
    expect(empty()).toContain(t().portfolio.noValuesTitle);
    await press(t().portfolio.openAccount('Broker'));
    expect(open).toHaveBeenCalledWith({ kind: 'account', id: 'a1' });
  });

  it('keepsTheTotalsAndAsksWhatTheValuesAreMadeOf', async () => {
    await show({
      accounts: [account('a1', 'Broker')],
      valuations: { a1: [valuation('a1', 1200, '2026-12-01')] },
    });
    expect(figures()).toEqual([
      `Market value${money(1200)}`,
      `Unrealised profit+ ${money(200)}+20%`,
    ]);
    expect(empty()).toContain(t().portfolio.noHoldingsTitle);
    expect(host.querySelector('.donut')).toBeNull();
  });

  it('waitsAndSaysWhatFailedRatherThanPartOfATotal', async () => {
    await show(two, {
      loaded: { valuations: false, assets: true } as Wealth['loaded'],
    });
    expect(host.querySelector('.totals, .empty')).toBeNull();
    const reload = vi.fn();
    await show(two, { valuationsError: 'The database is closed', reload });
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(
      'The database is closed',
    );
    expect(host.querySelector('.totals')).toBeNull();
    await press(t().common.retry);
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('the way in', () => {
  const card = (accounts: Account[]) =>
    act(async () =>
      root.render(
        <PortfolioCard w={wealth({ accounts, valuations: {} })} go={go} />,
      ),
    );

  it('isARowThatOnlyInvestmentAccountsBring', async () => {
    await card([account('a', 'Bank', { type: 'SAVINGS', marketValue: null })]);
    expect(host.textContent).toBe('');
    await card(two.accounts);
    await act(async () => host.querySelector('button')!.click());
    expect(go).toHaveBeenCalledWith('contas', 'portfolio');
  });
});

describe('the shared image', () => {
  // jsdom has no canvas: this one only keeps what is written on it.
  async function shared() {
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
    vi.spyOn(prototype, 'toBlob').mockImplementation((done) =>
      done(new Blob(['png'])),
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:portfolio');
    await press(t().year.share);
    await vi.waitFor(() => expect(click).toHaveBeenCalledOnce());
    return written;
  }

  it('holdsWhatTheScreenShows', async () => {
    await show(two);
    const written = await shared();
    expect(written[0]).toBe(t().portfolio.title);
    expect(written).toEqual(
      expect.arrayContaining([
        money(2300.1),
        `+ ${money(300.1)}`,
        money(100.02),
        'World index',
        money(1300.05),
        'Not broken down',
        money(900.03),
        t().portfolio.total,
      ]),
    );
  });

  it('hasNoAmountInPercentages', async () => {
    await show(two);
    await press(t().year.percentages);
    const written = await shared();
    expect(written).toEqual(
      expect.arrayContaining(['+15%', '56.5%', '39.1%', '100%', '2 assets']),
    );
    expect(written.join(' ')).not.toMatch(/€|2,?300|1,?300|900|100\.02/);
  });
});
