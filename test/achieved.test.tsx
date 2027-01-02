import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AchievementSheet, CompleteGoal } from '@/components/achievements';
import { BucketSheet, sheetTitle } from '@/components/flows';
import { Sheet } from '@/components/kit';
import { BucketsScreen } from '@/components/screens';
import { day, money, today, yesterday } from '@/lib/format';
import { t } from '@/lib/i18n';
import type { CompletedGoal, Dashboard } from '@/lib/types';
import { summarize, type Wealth } from '@/lib/use-wealth';

// Marking a goal as spent, the Achieved view and one goal's sheet, over a
// fake Wealth.

const src = vi.hoisted(() =>
  vi.fn(async (_goal: string, _photo: string): Promise<string | null> => null),
);
vi.mock('@/lib/photos', () => ({
  currentPhotos: () => ({ add: vi.fn(), src }),
}));

const JPEG = 'data:image/jpeg;base64,/9j/';

const achieved = (extra: Partial<CompletedGoal> = {}): CompletedGoal => ({
  id: 'g9',
  bucketId: 'b1',
  bucketName: 'Bike',
  bucketArchived: false,
  goalAmount: 500,
  goalObjective: null,
  completedOn: '2026-12-01',
  spentAmount: 450,
  photos: [],
  ...extra,
});

let host: HTMLDivElement;
let root: Root;
const open = vi.fn();
const close = vi.fn();
const go = vi.fn();
const writes = {
  completeGoal: vi.fn(async () => true),
  reopenGoal: vi.fn(async () => true),
  deleteGoal: vi.fn(async () => true),
  addPhotos: vi.fn(async (_id: string, _files: Blob[]) => true),
  removePhoto: vi.fn(async () => true),
};

function wealth(
  extra: Partial<Wealth> = {},
  { balance = 800, buckets = true } = {},
) {
  const data: Dashboard = {
    userId: 'u1',
    totalAmount: 1000,
    allocatedAmount: balance,
    availableAmount: 1000 - balance,
    accounts: [
      {
        id: 'a1',
        name: 'Everyday',
        type: 'SAVINGS',
        currentAmount: 1000,
        allocatedAmount: balance,
        availableAmount: 1000 - balance,
        buckets: buckets
          ? [
              {
                id: 'b1',
                name: 'Holidays',
                currentAmount: balance,
                goals: [
                  { id: 'g1', goalAmount: 500, goalObjective: null },
                  { id: 'g2', goalAmount: 1000, goalObjective: null },
                ],
              },
            ]
          : [],
      },
    ],
  };
  const summary = summarize(data);
  return {
    data,
    summary,
    buckets: summary.buckets,
    goals: summary.goals,
    places: summary.places,
    completed: [],
    completedError: '',
    recurring: [],
    due: [],
    loaded: {
      history: true,
      recurring: true,
      valuations: true,
      completed: true,
    },
    sync: { state: 'online', waiting: 0, refused: 0 },
    busy: false,
    error: '',
    setError: vi.fn(),
    want: () => () => {},
    ...writes,
    ...extra,
  } as unknown as Wealth;
}

const render = (node: ReactNode) => act(async () => root.render(node));
const button = (text: string) =>
  [...host.querySelectorAll('button')].find(
    (item) => item.textContent?.trim() === text,
  );
const named = (label: string) =>
  host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const press = (item: HTMLElement | null | undefined) =>
  act(async () => item!.click());
const amount = () =>
  host.querySelector<HTMLInputElement>('input[inputmode="decimal"]');
const submit = () =>
  host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
const type = (input: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  src.mockResolvedValue(null);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('marking a goal as spent', () => {
  const form = (w: Wealth, id = 'g1') =>
    render(<CompleteGoal w={w} open={open} close={close} id={id} />);

  it('startsAtTheGoalAndSaysWhatHappensToTheMoney', async () => {
    await form(wealth());
    expect(amount()!.value).toBe('500.00');
    const preview = host.querySelector('.preview')!.textContent;
    expect(preview).toContain(
      t().movement.expenseFromBucket(money(500), 'Everyday', 'Holidays'),
    );
    expect(preview).toContain(t().completeGoal.staysIn(money(300), 'Holidays'));
    await press(submit());
    expect(writes.completeGoal).toHaveBeenCalledWith('g1', {
      completedOn: today(),
      expense: { amount: '500.00', category: 'OTHER' },
    });
    expect(open).toHaveBeenCalledWith({
      kind: 'achievement',
      id: 'g1',
      fresh: true,
    });
  });

  it('startsAtTheBalanceWhenItIsLessAndRefusesMore', async () => {
    await form(wealth(), 'g2');
    expect(amount()!.value).toBe('800.00');
    await type(amount()!, '800.01');
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(
      t().completeGoal.onlyHas('Holidays', money(800)),
    );
    expect(submit().disabled).toBe(true);
    await type(amount()!, '750');
    expect(submit().disabled).toBe(false);
  });

  it('movesNoMoneyWhenTheSpendingIsRecordedAlready', async () => {
    await form(wealth());
    await press(host.querySelector<HTMLElement>('[role="switch"]'));
    expect(amount()).toBeNull();
    expect(host.querySelector('.chips')).toBeNull();
    expect(host.querySelector('.preview')!.textContent).toContain(
      t().completeGoal.noMoney,
    );
    await type(
      host.querySelector<HTMLInputElement>('input[type="date"]')!,
      yesterday(),
    );
    await press(submit());
    expect(writes.completeGoal).toHaveBeenCalledWith('g1', {
      completedOn: yesterday(),
    });
  });

  it('takesTheSpendingAsRecordedWhenTheBucketIsEmpty', async () => {
    await form(wealth({}, { balance: 0 }));
    const toggle = host.querySelector<HTMLElement>('[role="switch"]')!;
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(submit().disabled).toBe(false);
    await press(toggle);
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(
      t().completeGoal.empty('Holidays'),
    );
    expect(submit().disabled).toBe(true);
  });

  it('staysOpenAndSaysWhyWhenRefused', async () => {
    writes.completeGoal.mockResolvedValueOnce(false);
    await form(wealth());
    await press(submit());
    expect(open).not.toHaveBeenCalled();
    await form(wealth({ error: 'Goal is already completed' }));
    expect(host.querySelector('.alert')!.textContent).toBe(
      'Goal is already completed',
    );
  });

  it('isProminentInTheBucketOnceTheGoalIsReached', async () => {
    const w = wealth();
    await render(<BucketSheet w={w} open={open} close={close} id="b1" />);
    const reached = named(t().bucketSheet.markSpentOf(money(500)))!;
    const early = named(t().bucketSheet.markSpentOf(money(1000)))!;
    expect(reached.className).toContain('btn primary');
    expect(early.className).toContain('text-btn');
    await press(early);
    const state = { kind: 'complete-goal', id: 'g2', bucketId: 'b1' } as const;
    expect(open).toHaveBeenCalledWith(state);
    expect(sheetTitle(state, w)).toEqual({
      title: t().sheets.completeGoal,
      subtitle: 'Holidays',
    });
  });
});

describe('the Achieved view', () => {
  const screen = (w: Wealth, view = 'conquistas') =>
    render(<BucketsScreen w={w} open={open} go={go} view={view} />);
  const tab = (text: string) =>
    [...host.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (item) => item.textContent === text,
    );

  it('switchesByTheHash', async () => {
    await screen(wealth(), '');
    expect(tab(t().achieved.buckets)!.getAttribute('aria-selected')).toBe(
      'true',
    );
    await press(tab(t().achieved.title));
    expect(go).toHaveBeenLastCalledWith('finalidades', 'conquistas');
    await screen(wealth());
    await press(tab(t().achieved.buckets));
    expect(go).toHaveBeenLastCalledWith('finalidades', '');
  });

  it('isInReachWithNoBucketLeft', async () => {
    await screen(wealth({}, { buckets: false }), '');
    expect(host.querySelectorAll('[role="tab"]')).toHaveLength(2);
    await screen(wealth({ completed: [achieved()] }, { buckets: false }));
    expect(host.querySelectorAll('.achieved-card')).toHaveLength(1);
  });

  it('saysHowAGoalGetsThereWhenEmpty', async () => {
    await screen(wealth());
    expect(host.querySelector('.empty')!.textContent).toContain(
      t().achieved.emptyTitle,
    );
  });

  it('waitsForTheGoalsRatherThanSayingThereAreNone', async () => {
    const w = wealth();
    await screen({ ...w, loaded: { ...w.loaded, completed: false } });
    expect(host.querySelector('.empty')).toBeNull();
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('showsWhatWasSpentOrTheGoalAndLoadsOnlyTheCover', async () => {
    src.mockResolvedValue(JPEG);
    await screen(
      wealth({
        completed: [
          achieved({ photos: ['p1', 'p2'] }),
          achieved({ id: 'g8', spentAmount: null }),
        ],
      }),
    );
    const [first, second] =
      host.querySelectorAll<HTMLElement>('.achieved-card');
    expect(first.textContent).toContain('Bike');
    expect(first.textContent).toContain('€450.00');
    expect(first.textContent).toContain(day('2026-12-01'));
    expect(second.textContent).toContain('€500.00');
    expect(src.mock.calls).toEqual([['g9', 'p1']]);
    expect(first.querySelector('img')!.getAttribute('src')).toBe(JPEG);
    await press(first);
    expect(open).toHaveBeenCalledWith({ kind: 'achievement', id: 'g9' });
  });

  it('asksForACoverOnlyWhenItComesNear', async () => {
    let near = (_seen: boolean) => {};
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(report: (entries: object[]) => void) {
          near = (isIntersecting) => report([{ isIntersecting }]);
        }
        observe() {}
        disconnect() {}
      },
    );
    await screen(wealth({ completed: [achieved({ photos: ['p1'] })] }));
    await act(async () => near(false));
    expect(src).not.toHaveBeenCalled();
    await act(async () => near(true));
    expect(src).toHaveBeenCalledOnce();
  });
});

describe('one achieved goal', () => {
  const sheet = (
    goal: CompletedGoal,
    extra: Partial<Wealth> = {},
    fresh = false,
  ) =>
    render(
      <AchievementSheet
        w={wealth({ completed: [goal], ...extra })}
        open={open}
        close={close}
        id="g9"
        fresh={fresh}
      />,
    );
  const pick = (count: number) =>
    act(async () => {
      const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, 'files', {
        configurable: true,
        value: Array.from(
          { length: count },
          (_, index) => new File(['x'], `${index}.jpg`),
        ),
      });
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });

  it('congratulatesRightAfterAndOffersPhotos', async () => {
    await sheet(achieved(), {}, true);
    expect(document.activeElement!.textContent).toBe(
      t().achieved.congratulations,
    );
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.accept).toBe('image/*');
    expect(input.multiple).toBe(true);
    await pick(2);
    expect(writes.addPhotos.mock.calls[0][1]).toHaveLength(2);
  });

  it('stopsAtTenPhotosAndSaysHowManyWereLeftOut', async () => {
    const ids = Array.from({ length: 8 }, (_, index) => `p${index}`);
    await sheet(achieved({ photos: ids }));
    await pick(5);
    expect(writes.addPhotos.mock.calls[0][1]).toHaveLength(2);
    expect(host.querySelector('output')!.textContent).toBe(
      t().achieved.photosLeftOut(3, 10),
    );
    await sheet(achieved({ photos: [...ids, 'p8', 'p9'] }));
    expect(button(t().achieved.addPhotos)).toBeUndefined();
  });

  it('holdsThePlaceOfAPhotoWhileOfflineAndAsksAgainOnline', async () => {
    const goal = achieved({ photos: ['p1'] });
    await sheet(goal, { sync: { state: 'offline', waiting: 0, refused: 0 } });
    expect(host.querySelector('.photo-none')!.textContent).toBe(
      t().achieved.photoOffline,
    );
    expect(host.querySelector('img')).toBeNull();
    src.mockResolvedValue(JPEG);
    await sheet(goal);
    expect(host.querySelector('.photo-none')).toBeNull();
    expect(host.querySelector('img')!.alt).toBe(
      t().achieved.photoOf(1, 1, 'Bike'),
    );
  });

  it('saysAPhotoCouldNotBeLoadedWhenTheServerRefusesIt', async () => {
    src.mockRejectedValue(new Error('Photo not found'));
    await sheet(achieved({ photos: ['p1'] }));
    expect(host.querySelector('.photo-none')!.textContent).toBe(
      t().achieved.photoMissing,
    );
  });

  it('asksBeforeRemovingAPhoto', async () => {
    await sheet(achieved({ photos: ['p1', 'p2'] }));
    await press(named(t().achieved.removePhoto(2)));
    expect(writes.removePhoto).not.toHaveBeenCalled();
    await press(host.querySelector<HTMLElement>('.confirm .btn.danger'));
    expect(writes.removePhoto).toHaveBeenCalledWith('g9', 'p2');
  });

  it('asksBeforeReopeningAndSaysTheMoneyComesBack', async () => {
    await sheet(achieved());
    await press(button(t().achieved.reopenGoal));
    expect(host.textContent).toContain(
      t().achieved.reopenWarning(money(450), 'Bike'),
    );
    expect(writes.reopenGoal).not.toHaveBeenCalled();
    await press(button(t().achieved.reopen));
    expect(writes.reopenGoal).toHaveBeenCalledWith('g9');
    expect(close).toHaveBeenCalledOnce();
  });

  it('promisesNoMoneyBackWhenNoneWasRecorded', async () => {
    await sheet(achieved({ spentAmount: null }));
    await press(button(t().achieved.reopenGoal));
    expect(host.textContent).toContain(t().achieved.reopenNoMoney('Bike'));
  });

  it('asksBeforeDeletingAndHidesReopenWithTheBucketArchived', async () => {
    await sheet(achieved({ bucketArchived: true }));
    expect(button(t().achieved.reopenGoal)).toBeUndefined();
    await press(button(t().achieved.deleteGoal));
    expect(host.textContent).toContain(t().achieved.deleteWarning);
    expect(writes.deleteGoal).not.toHaveBeenCalled();
    await press(button(t().achieved.delete));
    expect(writes.deleteGoal).toHaveBeenCalledWith('g9');
  });

  it('staysOpenWhenThePhotoPickerIsClosedWithoutAChoice', async () => {
    Object.assign(HTMLDialogElement.prototype, {
      showModal(this: HTMLDialogElement) {
        this.open = true;
      },
    });
    await render(
      <Sheet open onClose={close} title="Bike">
        <input type="file" />
      </Sheet>,
    );
    const cancel = (target: Element) =>
      act(async () => {
        target.dispatchEvent(
          new Event('cancel', { bubbles: true, cancelable: true }),
        );
      });
    await cancel(host.querySelector('input')!);
    expect(close).not.toHaveBeenCalled();
    await cancel(host.querySelector('dialog')!);
    expect(close).toHaveBeenCalledOnce();
  });
});
