import { useEffect, useRef, useState } from 'react';
import { App as NativeApp } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import {
  Home as HomeIcon,
  Landmark,
  MonitorSmartphone,
  PieChart,
  Plus,
  ReceiptText,
  RefreshCw,
  Settings2,
} from 'lucide-react';
import { AchievementSheet, CompleteGoal } from '@/components/achievements';
import {
  AccountSheet,
  BucketSheet,
  DueSheet,
  MovementFlow,
  NewAccount,
  NewBucket,
  NewGoal,
  QuickAdd,
  RecurringSheet,
  SettingsSheet,
  sheetTitle,
  TransactionSheet,
  type SheetState,
} from '@/components/flows';
import { AssetSheet, ValuationSheet } from '@/components/holding-sheets';
import { Intro, introSeen } from '@/components/intro';
import { Sheet } from '@/components/kit';
import {
  AccountsScreen,
  BucketsScreen,
  HistoryScreen,
  HomeScreen,
  type Tab,
} from '@/components/screens';
import { PortfolioScreen } from '@/components/portfolio';
import { ServiceWorker } from '@/components/service-worker';
import { Move } from '@/components/move';
import { SyncIndicator, SyncSheet } from '@/components/sync';
import { Elsewhere, Picker, Welcome } from '@/components/welcome';
import { YearScreen } from '@/components/year';
import { initial } from '@/lib/format';
import { t, useLanguage } from '@/lib/i18n';
import { readReminders, syncReminders } from '@/lib/notifications';
import { isNative } from '@/lib/platform';
import { serverUrl } from '@/lib/server';
import { useTheme } from '@/lib/theme';
import { back } from '@/lib/back';
import { tabDirection } from '@/lib/motion';
import { dropMove, moveWanted, wantMove } from '@/lib/use-move';
import { useWealth, type Wealth } from '@/lib/use-wealth';

// Labels come from t() when the dock renders, in the language of the moment.
const TABS: { id: Tab; icon: typeof HomeIcon }[] = [
  { id: 'inicio', icon: HomeIcon },
  { id: 'contas', icon: Landmark },
  { id: 'finalidades', icon: PieChart },
  { id: 'historico', icon: ReceiptText },
];
// The hash names the tab and, after a slash, a view inside it, as in
// #historico/recorrentes. Home's #inicio/ano and Accounts' #contas/portfolio
// take the whole screen.
const hashParts = () =>
  (typeof location === 'undefined' ? '' : location.hash.slice(1)).split('/');
const tabFromHash = (): Tab => {
  const [hash] = hashParts();
  return TABS.some((item) => item.id === hash) ? (hash as Tab) : 'inicio';
};
const viewFromHash = () => hashParts()[1] ?? '';
const TAB_ORDER = TABS.map((item) => item.id);
type Nav = { tab: Tab; dir: -1 | 0 | 1 };
const moveTo =
  (next: Tab) =>
  (previous: Nav): Nav =>
    previous.tab === next
      ? previous
      : { tab: next, dir: tabDirection(TAB_ORDER, previous.tab, next) };

// Drag down from the top of the page to reload, as phones have taught everyone.
function usePullToRefresh(enabled: boolean, onRefresh: () => Promise<void>) {
  const [pull, setPull] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const start = useRef<number | null>(null);
  const distance = useRef(0);
  const refresh = useRef(onRefresh);
  useEffect(() => {
    refresh.current = onRefresh;
  });
  useEffect(() => {
    if (!enabled) return;
    const down = (event: TouchEvent) => {
      start.current =
        window.scrollY <= 0 && !document.querySelector('dialog[open]')
          ? event.touches[0].clientY
          : null;
    };
    const move = (event: TouchEvent) => {
      if (start.current === null) return;
      const dy = event.touches[0].clientY - start.current;
      distance.current = dy > 0 ? Math.min(110, dy * 0.45) : 0;
      setPull(distance.current);
    };
    const up = () => {
      if (start.current === null) return;
      start.current = null;
      if (distance.current > 64) {
        setSpinning(true);
        void refresh.current().finally(() => setSpinning(false));
      }
      distance.current = 0;
      setPull(0);
    };
    window.addEventListener('touchstart', down, { passive: true });
    window.addEventListener('touchmove', move, { passive: true });
    window.addEventListener('touchend', up);
    return () => {
      window.removeEventListener('touchstart', down);
      window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', up);
    };
  }, [enabled]);
  return { pull, spinning };
}

// Lets a browser agent read what is on screen, when the browser offers it.
function useModelContext(w: Wealth) {
  useEffect(() => {
    const context = (
      document as Document & {
        modelContext?: {
          registerTool: (
            tool: {
              name: string;
              description: string;
              inputSchema: object;
              annotations: object;
              execute: (input: unknown) => unknown;
            },
            options: { signal: AbortSignal },
          ) => void | Promise<void>;
        };
      }
    ).modelContext;
    if (!context) return;
    const lifecycle = new AbortController();
    try {
      void Promise.resolve(
        context.registerTool(
          {
            name: 'read_wealth_dashboard',
            description:
              'Read the currently loaded wealth dashboard and transaction history without making changes.',
            inputSchema: {
              type: 'object',
              properties: {},
              additionalProperties: false,
            },
            annotations: { readOnlyHint: true },
            execute(input) {
              if (
                !input ||
                typeof input !== 'object' ||
                Object.keys(input).length
              )
                throw new Error('Expected an empty object.');
              return {
                connected: Boolean(w.data.userId),
                dashboard: w.data.userId ? w.data : null,
                transactions: w.data.userId ? w.transactions : [],
              };
            },
          },
          { signal: lifecycle.signal },
        ),
      ).catch(() => {});
    } catch {
      /* Optional browser capability. */
    }
    return () => lifecycle.abort();
  }, [w.data, w.transactions]);
}

export default function Page() {
  const w = useWealth();
  const [theme, setTheme] = useTheme();
  // Subscribed here, at the root, so a new language renders the whole tree.
  const [language] = useLanguage();
  // The tab and the way the dock moved to reach it, for the slide in.
  const [nav, setNav] = useState<Nav>({ tab: 'inicio', dir: 0 });
  const tab = nav.tab;
  const [view, setView] = useState('');
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetKey, setSheetKey] = useState(0);
  const [intro, setIntro] = useState(false);
  // Moving this device's data to a server, which may have left the page to
  // sign in and come back.
  const [moving, setMoving] = useState(moveWanted);
  const connected = Boolean(w.data.userId);
  const firstName = (w.me?.name ?? '').split(' ')[0];

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setNav({ tab: tabFromHash(), dir: 0 });
      setView(viewFromHash());
      setIntro(!introSeen());
    });
    const follow = () => {
      setNav(moveTo(tabFromHash()));
      setView(viewFromHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', follow);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('hashchange', follow);
    };
  }, []);

  function go(next: Tab, nextView = '') {
    if (next === tab && nextView === view) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    location.hash = nextView ? `${next}/${nextView}` : next;
  }
  function open(next: SheetState) {
    w.setError('');
    setSheet(next);
    setSheetKey((key) => key + 1);
    setSheetOpen(true);
  }
  const close = () => setSheetOpen(false);

  // The Android back button closes the sheet, then returns from the portfolio
  // to Accounts, then home, then leaves, unless a screen in the page's place took it (lib/back.ts).
  const state = useRef({ sheetOpen, tab, view });
  useEffect(() => {
    state.current = { sheetOpen, tab, view };
  }, [sheetOpen, tab, view]);
  useEffect(() => {
    if (!isNative()) return;
    const button = NativeApp.addListener('backButton', () =>
      back(() => {
        if (state.current.sheetOpen) setSheetOpen(false);
        else if (state.current.tab === 'contas' && state.current.view)
          location.hash = 'contas';
        else if (state.current.tab !== 'inicio' || state.current.view)
          location.hash = 'inicio';
        else void NativeApp.exitApp();
      }),
    );
    // Tapping a reminder jumps to the tab it is about.
    const tapped = LocalNotifications.addListener(
      'localNotificationActionPerformed',
      (action) => {
        const kind = action.notification.extra?.kind;
        location.hash = kind === 'goal' ? 'finalidades' : 'contas';
      },
    );
    return () => {
      void button.then((handle) => handle.remove());
      void tapped.then((handle) => handle.remove());
    };
  }, []);

  // Reminders follow the data, whose dates and amounts change on every
  // refresh, and the language they are written in.
  useEffect(() => {
    if (!w.data.userId) return;
    syncReminders(readReminders(), w.buckets).catch(() => {
      /* Reminders are best effort; the app works without them. */
    });
  }, [w.data.userId, w.buckets, language]);

  useModelContext(w);
  const { pull, spinning } = usePullToRefresh(connected, () => w.reload());

  const props = { w, open, close };
  const body = !sheet ? null : sheet.kind === 'quick' ? (
    <QuickAdd {...props} />
  ) : sheet.kind === 'movement' ? (
    <MovementFlow
      {...props}
      preset={sheet.preset}
      initial={sheet.draft}
      repeat={sheet.repeat}
      redo={sheet.redo}
    />
  ) : sheet.kind === 'recurring' ? (
    <RecurringSheet {...props} id={sheet.id} />
  ) : sheet.kind === 'due' ? (
    <DueSheet {...props} id={sheet.id} redo={sheet.redo} />
  ) : sheet.kind === 'account' ? (
    <AccountSheet {...props} id={sheet.id} redo={sheet.redo} />
  ) : sheet.kind === 'bucket' ? (
    <BucketSheet {...props} id={sheet.id} redo={sheet.redo} />
  ) : sheet.kind === 'transaction' ? (
    <TransactionSheet {...props} id={sheet.id} redo={sheet.redo} />
  ) : sheet.kind === 'valuation' ? (
    <ValuationSheet
      {...props}
      accountId={sheet.accountId}
      id={sheet.id}
      redo={sheet.redo}
    />
  ) : sheet.kind === 'asset' ? (
    <AssetSheet {...props} id={sheet.id} redo={sheet.redo} />
  ) : sheet.kind === 'new-account' ? (
    <NewAccount {...props} />
  ) : sheet.kind === 'new-bucket' ? (
    <NewBucket {...props} accountId={sheet.accountId} />
  ) : sheet.kind === 'new-goal' ? (
    <NewGoal {...props} bucketId={sheet.bucketId} />
  ) : sheet.kind === 'complete-goal' ? (
    <CompleteGoal {...props} id={sheet.id} />
  ) : sheet.kind === 'achievement' ? (
    <AchievementSheet {...props} id={sheet.id} fresh={sheet.fresh} />
  ) : sheet.kind === 'sync' ? (
    <SyncSheet {...props} />
  ) : (
    <SettingsSheet
      {...props}
      theme={theme}
      setTheme={setTheme}
      onIntro={() => {
        close();
        setIntro(true);
      }}
      onMove={() => {
        close();
        wantMove();
        setMoving(true);
      }}
    />
  );
  const heading = sheet ? sheetTitle(sheet, w) : { title: '' };

  // Another tab holds the data on this device: nothing here may change it,
  // so no sheet stays open either.
  if (w.elsewhere)
    return (
      <div className="app">
        <ServiceWorker />
        <header className="topbar plain">
          <span />
          {/* Holds the height the settings button gives the other screens. */}
          <span className="icon-btn" aria-hidden="true" />
        </header>
        <main>
          <Elsewhere w={w} />
        </main>
      </div>
    );

  // Local mode only: the device's data must be open to be moved.
  if (moving && w.mode?.kind === 'local' && connected)
    return (
      <div className="app">
        <ServiceWorker />
        <header className="topbar plain">
          <span />
          <span className="icon-btn" aria-hidden="true" />
        </header>
        <main>
          <Move
            onClose={() => {
              dropMove();
              setMoving(false);
            }}
            onUseServer={() => {
              dropMove();
              void w.chooseMode({ kind: 'server', url: serverUrl() });
            }}
          />
        </main>
      </div>
    );

  return (
    <div className="app">
      <ServiceWorker />
      {/* The intro follows the choice of where the data is kept. */}
      {intro && w.mode && <Intro onDone={() => setIntro(false)} />}

      {!connected ? (
        w.restoring ? (
          <div className="splash" aria-label={t().common.loading}>
            <span className="brand-mark" />
          </div>
        ) : (
          <>
            <header className="topbar plain">
              <span />
              <button
                type="button"
                className="icon-btn"
                aria-label={t().shell.settings}
                onClick={() => open({ kind: 'settings' })}
              >
                <Settings2 />
              </button>
            </header>
            <main>{w.mode ? <Welcome w={w} /> : <Picker w={w} />}</main>
          </>
        )
      ) : (
        <>
          <div
            className="pull"
            data-ready={pull > 64 || spinning ? '' : undefined}
            style={{
              ['--pull' as string]: spinning ? 56 : pull,
            }}
            aria-hidden="true"
          >
            <RefreshCw className={spinning ? 'spin' : undefined} />
          </div>
          <header className="topbar">
            <button
              type="button"
              className="who"
              aria-label={t().shell.profileAndSettings}
              onClick={() => open({ kind: 'settings' })}
            >
              <span className="avatar">
                {w.mode?.kind === 'local' ? (
                  <MonitorSmartphone />
                ) : (
                  initial(w.me?.name ?? w.me?.email)
                )}
              </span>
              <span>
                <small>{t().shell.hello}</small>
                <b>{firstName || t().shell.welcome}</b>
              </span>
            </button>
            <span className="topbar-actions">
              <SyncIndicator w={w} open={open} />
              <button
                type="button"
                className="icon-btn"
                aria-label={t().shell.refresh}
                disabled={w.busy}
                onClick={() => void w.reload()}
              >
                <RefreshCw className={w.busy ? 'spin' : undefined} />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={t().shell.settingsAndSession}
                onClick={() => open({ kind: 'settings' })}
              >
                <Settings2 />
              </button>
            </span>
          </header>
          {w.error && !sheetOpen && (
            <p className="alert floating" role="alert">
              {w.error}
            </p>
          )}
          <main key={tab} className="tab-view" data-dir={nav.dir}>
            {tab === 'inicio' &&
              (view === 'ano' ? (
                <YearScreen w={w} open={open} go={go} />
              ) : (
                <HomeScreen w={w} open={open} go={go} />
              ))}
            {tab === 'contas' &&
              (view === 'portfolio' ? (
                <PortfolioScreen w={w} open={open} go={go} />
              ) : (
                <AccountsScreen w={w} open={open} go={go} />
              ))}
            {tab === 'finalidades' && (
              <BucketsScreen w={w} open={open} go={go} view={view} />
            )}
            {tab === 'historico' && (
              <HistoryScreen w={w} open={open} go={go} view={view} />
            )}
          </main>
          <nav
            className="dock"
            aria-label={t().shell.navigation}
            style={{ ['--tab' as string]: TAB_ORDER.indexOf(tab) }}
          >
            <span className="dock-dot" aria-hidden="true" />
            {TABS.slice(0, 2).map((item) => (
              <DockTab key={item.id} item={item} tab={tab} go={go} />
            ))}
            <button
              type="button"
              className="dock-plus"
              aria-label={t().shell.recordOrCreate}
              onClick={() => open({ kind: 'quick' })}
            >
              <Plus />
            </button>
            {TABS.slice(2).map((item) => (
              <DockTab key={item.id} item={item} tab={tab} go={go} />
            ))}
          </nav>
        </>
      )}

      {w.notice && (
        <output className="toast" key={w.notice}>
          {w.notice}
        </output>
      )}

      <Sheet
        open={sheetOpen}
        onClose={close}
        locked={w.busy}
        title={heading.title}
        subtitle={heading.subtitle}
      >
        <div key={sheetKey} className="sheet-content">
          {body}
        </div>
      </Sheet>
    </div>
  );
}

function DockTab({
  item,
  tab,
  go,
}: {
  item: (typeof TABS)[number];
  tab: Tab;
  go: (tab: Tab) => void;
}) {
  return (
    <button
      type="button"
      className="dock-tab"
      aria-current={tab === item.id ? 'page' : undefined}
      onClick={() => go(item.id)}
    >
      <item.icon />
      <span>{t().tabs[item.id]}</span>
    </button>
  );
}
