'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDownLeft,
  ArrowDownToDot,
  ArrowLeftRight,
  ArrowUpRight,
  Home,
  Landmark,
  PiggyBank,
  PieChart,
  Plus,
  ReceiptText,
  TrendingUp,
} from 'lucide-react';
import { DateTile } from '@/components/recurring';
import { t } from '@/lib/i18n';

// Seen once per device; Settings can show it again.
const STORED_INTRO = 'wealth:intro:v1';
export function introSeen() {
  try {
    return localStorage.getItem(STORED_INTRO) === '1';
  } catch {
    return true;
  }
}
function markSeen() {
  try {
    localStorage.setItem(STORED_INTRO, '1');
  } catch {
    /* Then it may show again; harmless. */
  }
}

type Slide = { title: string; text: string; art: ReactNode };

// Built at render, in the language of the moment.
const slides = (say = t().intro): Slide[] => [
  {
    title: say.allTitle,
    text: say.allText,
    art: (
      <div className="art-hero">
        <small>{t().home.worth}</small>
        <b>
          {say.worth[0]}
          <span>{say.worth[1]}</span>
        </b>
        <em>{say.gain}</em>
        <div className="art-bar">
          <i style={{ flexGrow: 5, ['--c' as string]: 'var(--purpose-1)' }} />
          <i style={{ flexGrow: 3, ['--c' as string]: 'var(--purpose-2)' }} />
          <i style={{ flexGrow: 2, ['--c' as string]: 'var(--purpose-3)' }} />
          <i className="hatched" style={{ flexGrow: 2 }} />
        </div>
      </div>
    ),
  },
  {
    title: say.accountsTitle,
    text: say.accountsText,
    art: (
      <ul className="art-list">
        <li>
          <span style={{ ['--c' as string]: 'var(--place-1)' }}>
            <Landmark />
          </span>
          {say.bank}
          <b>{say.bankAmount}</b>
        </li>
        <li>
          <span style={{ ['--c' as string]: 'var(--place-2)' }}>
            <TrendingUp />
          </span>
          {say.broker}
          <b>{say.brokerAmount}</b>
        </li>
        <li>
          <span style={{ ['--c' as string]: 'var(--place-3)' }}>
            <PiggyBank />
          </span>
          {say.piggy}
          <b>{say.piggyAmount}</b>
        </li>
      </ul>
    ),
  },
  {
    title: say.bucketsTitle,
    text: say.bucketsText,
    art: (
      <div className="art-goals">
        {[
          [t().newBucket.suggestions[0], 'var(--purpose-1)', 82],
          [t().newBucket.suggestions[1], 'var(--purpose-2)', 45],
          [t().newBucket.suggestions[2], 'var(--purpose-3)', 100],
        ].map(([name, color, done]) => (
          <div key={color as string} style={{ ['--c' as string]: color }}>
            <svg viewBox="0 0 40 40" aria-hidden="true">
              <circle cx="20" cy="20" r="16" className="ring-track" />
              <circle
                cx="20"
                cy="20"
                r="16"
                className="ring-fill"
                style={{
                  stroke: color as string,
                  strokeDasharray: `${((done as number) / 100) * 100.5} 100.5`,
                }}
              />
            </svg>
            <b>{name}</b>
            <small>{done}%</small>
          </div>
        ))}
      </div>
    ),
  },
  {
    title: say.recurringTitle,
    text: say.recurringText,
    art: (
      <ul className="art-recurring">
        <li>
          <DateTile date="2026-12-01" effect="EXPENSE" />
          <span>
            {say.rent}
            <small>{t().recurring.everyMonth(1)}</small>
          </span>
          <b>{say.rentAmount}</b>
          <em>{t().common.confirm}</em>
        </li>
        <li>
          <DateTile date="2026-12-05" effect="INCOME" />
          <span>
            {say.salary}
            <small>{t().recurring.everyMonth(5)}</small>
          </span>
          <b className="in">{say.salaryAmount}</b>
        </li>
        <li>
          <DateTile date="2026-12-18" effect="EXPENSE" />
          <span>
            Netflix
            <small>{t().recurring.everyMonth(18)}</small>
          </span>
          <b>{say.netflixAmount}</b>
        </li>
      </ul>
    ),
  },
  {
    title: say.plusTitle,
    text: say.plusText,
    art: (
      <div className="art-plus">
        <div className="art-tiles">
          <span data-kind="income">
            <ArrowDownLeft /> {t().presets.INCOME.title}
          </span>
          <span data-kind="expense">
            <ArrowUpRight /> {t().presets.EXPENSE.title}
          </span>
          <span data-kind="transfer">
            <ArrowLeftRight /> {t().presets.TRANSFER.title}
          </span>
          <span data-kind="allocate">
            <ArrowDownToDot /> {t().presets.ALLOCATE.title}
          </span>
        </div>
        <div className="art-dock">
          <Home />
          <Landmark />
          <i>
            <Plus />
          </i>
          <PieChart />
          <ReceiptText />
        </div>
      </div>
    ),
  },
];

export function Intro({ onDone }: { onDone: () => void }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const all = slides();
  const last = index === all.length - 1;

  useEffect(() => {
    const node = track.current;
    if (!node) return;
    const onScroll = () =>
      setIndex(Math.round(node.scrollLeft / Math.max(1, node.clientWidth)));
    node.addEventListener('scroll', onScroll, { passive: true });
    return () => node.removeEventListener('scroll', onScroll);
  }, []);

  function goTo(next: number) {
    const node = track.current;
    if (!node) return;
    node.scrollTo({ left: next * node.clientWidth, behavior: 'smooth' });
  }
  function finish() {
    markSeen();
    onDone();
  }

  return (
    <section className="intro" aria-label={t().intro.label}>
      <div className="intro-top">
        <span className="brand">
          <span className="brand-mark" aria-hidden="true" />
          wealth
        </span>
        {!last && (
          <button type="button" className="text-btn" onClick={finish}>
            {t().intro.skip}
          </button>
        )}
      </div>
      <div className="intro-track" ref={track}>
        {all.map((slide, at) => (
          <section
            key={at}
            className="intro-slide"
            data-active={at === index ? '' : undefined}
            aria-hidden={at !== index}
          >
            <div className="intro-art">{slide.art}</div>
            <h2>{slide.title}</h2>
            <p>{slide.text}</p>
          </section>
        ))}
      </div>
      <div className="intro-foot">
        <div className="dots" aria-hidden="true">
          {all.map((slide, at) => (
            <i key={at} data-on={at === index ? '' : undefined} />
          ))}
        </div>
        <button
          type="button"
          className="btn primary wide"
          onClick={() => (last ? finish() : goTo(index + 1))}
        >
          {last ? t().intro.start : t().intro.next}
        </button>
      </div>
    </section>
  );
}
