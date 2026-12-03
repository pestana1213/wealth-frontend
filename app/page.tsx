import { useEffect, useRef, useState } from 'react';
import { App as NativeApp } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import {
  Home as HomeIcon,
  Landmark,
  PieChart,
  Plus,
  ReceiptText,
  RefreshCw,
  Settings2,
} from 'lucide-react';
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
import { Intro, introSeen } from '@/components/intro';
import { Sheet } from '@/components/kit';
import {
  AccountsScreen,
  BucketsScreen,
  HistoryScreen,
  HomeScreen,
  type Tab,
} from '@/components/screens';
import { ServiceWorker } from '@/components/service-worker';
import { Welcome } from '@/components/welcome';
import { initial } from '@/lib/format';
import { readReminders, syncReminders } from '@/lib/notifications';
import { isNative } from '@/lib/platform';
import { useTheme } from '@/lib/theme';
import { useWealth, type Wealth } from '@/lib/use-wealth';

const TABS: { id: Tab; label: string; icon: typeof HomeIcon }[] = [
  { id: 'inicio', label: 'Início', icon: HomeIcon },
  { id: 'contas', label: 'Contas', icon: Landmark },
  { id: 'finalidades', label: 'Finalidades', icon: PieChart },
  { id: 'historico', label: 'Histórico', icon: ReceiptText },
];
// The hash names the tab and, after a slash, a view inside it, as in
// #historico/recorrentes.
const hashParts = () =>
  (typeof location === 'undefined' ? '' : location.hash.slice(1)).split('/');
const tabFromHash = (): Tab => {
  const [hash] = hashParts();
  return TABS.some((item) => item.id === hash) ? (hash as Tab) : 'inicio';
};
const viewFromHash = () => hashParts()[1] ?? '';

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
  const [tab, setTab] = useState<Tab>('inicio');
  const [view, setView] = useState('');
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetKey, setSheetKey] = useState(0);
  const [intro, setIntro] = useState(false);
  const connected = Boolean(w.data.userId);
  const firstName = (w.me?.name ?? '').split(' ')[0];

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setTab(tabFromHash());
      setView(viewFromHash());
      setIntro(!introSeen());
    });
    const follow = () => {
      setTab(tabFromHash());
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

  // The Android back button closes the sheet, then returns home, then leaves.
  const state = useRef({ sheetOpen, tab });
  useEffect(() => {
    state.current = { sheetOpen, tab };
  }, [sheetOpen, tab]);
  useEffect(() => {
    if (!isNative()) return;
    const back = NativeApp.addListener('backButton', () => {
      if (state.current.sheetOpen) setSheetOpen(false);
      else if (state.current.tab !== 'inicio') location.hash = 'inicio';
      else void NativeApp.exitApp();
    });
    // Tapping a reminder jumps to the tab it is about.
    const tapped = LocalNotifications.addListener(
      'localNotificationActionPerformed',
      (action) => {
        const kind = action.notification.extra?.kind;
        location.hash = kind === 'goal' ? 'finalidades' : 'contas';
      },
    );
    return () => {
      void back.then((handle) => handle.remove());
      void tapped.then((handle) => handle.remove());
    };
  }, []);

  // Goal reminders follow the data: dates and amounts change on every refresh.
  useEffect(() => {
    if (!w.data.userId) return;
    syncReminders(readReminders(), w.buckets).catch(() => {
      /* Reminders are best effort; the app works without them. */
    });
  }, [w.data.userId, w.buckets]);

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
    />
  ) : sheet.kind === 'recurring' ? (
    <RecurringSheet {...props} id={sheet.id} />
  ) : sheet.kind === 'due' ? (
    <DueSheet {...props} id={sheet.id} />
  ) : sheet.kind === 'account' ? (
    <AccountSheet {...props} id={sheet.id} />
  ) : sheet.kind === 'bucket' ? (
    <BucketSheet {...props} id={sheet.id} />
  ) : sheet.kind === 'transaction' ? (
    <TransactionSheet {...props} id={sheet.id} />
  ) : sheet.kind === 'new-account' ? (
    <NewAccount {...props} />
  ) : sheet.kind === 'new-bucket' ? (
    <NewBucket {...props} accountId={sheet.accountId} />
  ) : sheet.kind === 'new-goal' ? (
    <NewGoal {...props} bucketId={sheet.bucketId} />
  ) : (
    <SettingsSheet
      {...props}
      theme={theme}
      setTheme={setTheme}
      onIntro={() => {
        close();
        setIntro(true);
      }}
    />
  );
  const heading = sheet ? sheetTitle(sheet, w) : { title: '' };

  return (
    <div className="app">
      <ServiceWorker />
      {intro && <Intro onDone={() => setIntro(false)} />}

      {!connected ? (
        w.restoring ? (
          <div className="splash" aria-label="A carregar">
            <span className="brand-mark" />
          </div>
        ) : (
          <>
            <header className="topbar plain">
              <span />
              <button
                type="button"
                className="icon-btn"
                aria-label="Definições"
                onClick={() => open({ kind: 'settings' })}
              >
                <Settings2 />
              </button>
            </header>
            <main>
              <Welcome w={w} />
            </main>
          </>
        )
      ) : (
        <>
          <div
            className="pull"
            data-ready={pull > 64 || spinning ? '' : undefined}
            style={{
              ['--pull' as string]: `${spinning ? 56 : pull}px`,
            }}
            aria-hidden="true"
          >
            <RefreshCw className={spinning ? 'spin' : undefined} />
          </div>
          <header className="topbar">
            <button
              type="button"
              className="who"
              aria-label="Perfil e definições"
              onClick={() => open({ kind: 'settings' })}
            >
              <span className="avatar">
                {initial(w.me?.name ?? w.me?.email)}
              </span>
              <span>
                <small>Olá,</small>
                <b>{firstName || 'bem-vindo'}</b>
              </span>
            </button>
            <span className="topbar-actions">
              <button
                type="button"
                className="icon-btn"
                aria-label="Atualizar"
                disabled={w.busy}
                onClick={() => void w.reload()}
              >
                <RefreshCw className={w.busy ? 'spin' : undefined} />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="Definições e sessão"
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
          <main key={tab} className="tab-view">
            {tab === 'inicio' && <HomeScreen w={w} open={open} go={go} />}
            {tab === 'contas' && <AccountsScreen w={w} open={open} go={go} />}
            {tab === 'finalidades' && (
              <BucketsScreen w={w} open={open} go={go} />
            )}
            {tab === 'historico' && (
              <HistoryScreen w={w} open={open} go={go} view={view} />
            )}
          </main>
          <nav className="dock" aria-label="Navegação">
            {TABS.slice(0, 2).map((item) => (
              <DockTab key={item.id} item={item} tab={tab} go={go} />
            ))}
            <button
              type="button"
              className="dock-plus"
              aria-label="Registar ou criar"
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
      <span>{item.label}</span>
    </button>
  );
}
