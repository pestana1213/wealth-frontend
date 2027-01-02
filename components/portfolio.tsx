'use client';
import { useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Plus,
  Share2,
  TrendingUp,
} from 'lucide-react';
import type { Open } from '@/components/flows';
import {
  assetLook,
  HoldingItem,
  holdingSegments,
  NOT_BROKEN_DOWN,
} from '@/components/holdings';
import { Alert, Empty, Segmented, SkeletonList } from '@/components/kit';
import {
  DonutChart,
  PortfolioImage,
  type Figure,
  type Rows,
} from '@/components/portfolio-chart';
import type { Tab } from '@/components/screens';
import { foldSegments, MORE_ID } from '@/lib/breakdown';
import { day, money, percent, signed, today } from '@/lib/format';
import { portfolioOf, unvalued, type Portfolio } from '@/lib/holdings';
import { locale, t } from '@/lib/i18n';
import { cancelled } from '@/lib/local/backup';
import { shareChart } from '@/lib/share-image';
import { useNeed, type Wealth } from '@/lib/use-wealth';
import { percentText } from '@/lib/year';

/*
 * The investments together (#contas/portfolio): what they are worth, and in
 * which assets, whatever account holds them. It has the style of the Year
 * screen and is shared the same way.
 */

type Go = (tab: Tab, view?: string) => void;

const investsIn = (w: Wealth) =>
  w.data.accounts.filter(
    (item) => item.type === 'INVESTMENT' || item.marketValue != null,
  );

/* ================================================================== Card on Accounts */
export function PortfolioCard({ w, go }: { w: Wealth; go: Go }) {
  if (!investsIn(w).length) return null;
  return (
    <button
      type="button"
      className="card nudge"
      onClick={() => go('contas', 'portfolio')}
    >
      <span className="nudge-icon">
        <Briefcase />
      </span>
      <span>
        <b>{t().portfolio.title}</b>
        <small>{t().portfolio.cardText}</small>
      </span>
      <ArrowRight className="chev" />
    </button>
  );
}

/* ================================================================== Screen */
export function PortfolioScreen({
  w,
  open,
  go,
}: {
  w: Wealth;
  open: Open;
  go: Go;
}) {
  useNeed(w, 'valuations', 'assets');
  const say = t().portfolio;
  const error = w.valuationsError || w.assetsError;
  const ready = w.loaded.valuations && w.loaded.assets;
  const investing = investsIn(w);
  const portfolio = ready
    ? portfolioOf(w.data.accounts, w.valuations, w.assets)
    : null;
  return (
    <div className="screen">
      <button
        type="button"
        className="text-btn year-back"
        onClick={() => go('contas')}
      >
        <ArrowLeft /> {t().tabs.contas}
      </button>
      <header className="screen-head">
        <div>
          <p className="eyebrow">{say.eyebrow}</p>
          <h1>{say.title}</h1>
        </div>
      </header>
      {error ? (
        // Part of the values would make a smaller total than there is.
        <>
          <Alert>{error}</Alert>
          <button
            type="button"
            className="btn ghost wide"
            disabled={w.busy}
            onClick={() => void w.reload()}
          >
            {t().common.retry}
          </button>
        </>
      ) : !investing.length ? (
        <Empty
          icon={<Briefcase />}
          title={say.noAccountsTitle}
          text={say.noAccountsText}
          action={
            <button
              type="button"
              className="btn primary"
              onClick={() => open({ kind: 'new-account' })}
            >
              <Plus /> {t().common.addAccount}
            </button>
          }
        />
      ) : !ready ? (
        <SkeletonList rows={5} />
      ) : !portfolio ? (
        <Empty
          icon={<TrendingUp />}
          title={say.noValuesTitle}
          text={say.noValuesText}
          action={<OpenAccount w={w} open={open} id={investing[0].id} />}
        />
      ) : (
        <Recap w={w} open={open} portfolio={portfolio} />
      )}
    </div>
  );
}

function OpenAccount({ w, open, id }: { w: Wealth; open: Open; id: string }) {
  const name = w.data.accounts.find((item) => item.id === id)?.name ?? '';
  return (
    <button
      type="button"
      className="btn primary"
      onClick={() => open({ kind: 'account', id })}
    >
      <span className="clip">{t().portfolio.openAccount(name)}</span>
    </button>
  );
}

type Show = 'amounts' | 'percentages';

const DRAWN = 5; // assets in the chart; the rest are its "Others"
const TOP = 3;

function Recap({
  w,
  open,
  portfolio,
}: {
  w: Wealth;
  open: Open;
  portfolio: Portfolio;
}) {
  const say = t().portfolio;
  const [show, setShow] = useState<Show>('amounts');
  const [sharing, setSharing] = useState(false);
  const image = useRef<SVGSVGElement>(null);
  const look = assetLook(w);
  const inPercent = show === 'percentages';
  const { holdings, gain, invested } = portfolio;
  const shareOf = (amount: number) =>
    percentText(percent(amount, portfolio.value));
  const value = (amount: number) =>
    inPercent ? shareOf(amount) : money(amount);

  const segments = holdingSegments(holdings, portfolio.rest, look).filter(
    (item) => item.amount > 0,
  );
  const drawn = foldSegments(segments, DRAWN).map((item) =>
    item.id === MORE_ID ? { ...item, name: say.others } : item,
  );
  const held = segments.filter((item) => item.id !== NOT_BROKEN_DOWN);
  const top = held.length > TOP ? held.slice(0, TOP) : [];

  // The gain in percent of what was put in; nothing to compare with when
  // nothing was.
  const gainPercent =
    invested > 0
      ? `${gain > 0 ? '+' : ''}${percentText((gain / invested) * 100)}`
      : '—';
  const tone = gain < 0 ? 'out' : gain > 0 ? 'in' : undefined;
  const figures: (Figure & { sub?: string })[] = [
    ...(inPercent
      ? []
      : [{ label: say.marketValue, value: money(portfolio.value) }]),
    {
      label: say.profit,
      value: inPercent ? gainPercent : gain ? signed(gain) : money(0),
      sub: inPercent ? undefined : gainPercent,
      tone,
    },
    // With nothing broken down, nobody has said whether any of it is cash.
    ...(held.length
      ? [
          {
            label: say.cash,
            value: value(portfolio.cash),
            sub: inPercent ? undefined : shareOf(portfolio.cash),
          },
        ]
      : []),
  ];
  const middle = inPercent
    ? { label: say.title, value: say.count(held.length) }
    : { label: say.marketValue, value: money(portfolio.value) };
  const dated =
    portfolio.from === portfolio.to
      ? say.valuesOn(day(portfolio.from))
      : say.oldestValue(day(portfolio.from));
  const missing = unvalued(w.data.accounts, w.valuations);

  async function share() {
    if (!image.current || sharing) return;
    setSharing(true);
    w.setError('');
    try {
      await shareChart(
        image.current,
        {
          lead: say.title,
          notes: [dated, ...(inPercent ? [say.ofValue] : [])],
        },
        `wealth-portfolio-${today()}.png`,
      );
    } catch (e) {
      if (!cancelled(e)) w.setError((e as Error).message);
    } finally {
      setSharing(false);
    }
  }

  const rows: Rows[] = [
    ...(top.length ? [{ title: say.topThree, items: top, ranked: true }] : []),
    { title: say.all, items: segments },
  ];
  const total = { label: say.total, value: value(portfolio.value) };
  return (
    <div className="year-body">
      <p className="footnote year-period">{dated}</p>
      <Segmented<Show>
        label={t().year.show}
        options={[
          { value: 'amounts', label: t().year.amounts },
          { value: 'percentages', label: t().year.percentages },
        ]}
        value={show}
        onChange={setShow}
      />
      {inPercent && <p className="year-basis">{say.ofValue}</p>}
      <dl className="totals portfolio-figures" data-count={figures.length}>
        {figures.map((item) => (
          <div key={item.label}>
            <dt>{item.label}</dt>
            <dd className={item.tone}>{item.value}</dd>
            {item.sub && <dd className="sub">{item.sub}</dd>}
          </div>
        ))}
      </dl>
      {missing.length > 0 && (
        <p className="footnote totals-note">
          {say.unvalued(
            new Intl.ListFormat(locale()).format(
              missing.map((item) => item.name),
            ),
            missing.length,
          )}
        </p>
      )}
      {held.length ? (
        <>
          <section
            className="card year-chart"
            aria-labelledby="portfolio-chart-title"
          >
            <h2 id="portfolio-chart-title">{say.chartTitle}</h2>
            <DonutChart
              segments={drawn}
              label={say.chartOf}
              middle={middle}
              value={value}
            />
            <ul className="legend">
              {drawn.map((item) => (
                <li key={item.id}>
                  <i
                    className={item.hatched ? 'dot hatched' : 'dot'}
                    style={{ ['--c' as string]: item.color }}
                  />
                  <span>{item.name}</span>
                  <b>{shareOf(item.amount)}</b>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="btn ghost wide"
              disabled={sharing}
              onClick={() => void share()}
            >
              <Share2 /> {sharing ? t().year.sharing : t().year.share}
            </button>
            {/* What is shared, laid out for the image and never shown here. */}
            <div className="image-source" aria-hidden="true">
              <PortfolioImage
                ref={image}
                figures={figures}
                segments={drawn}
                middle={middle}
                rows={rows}
                total={total}
                value={value}
              />
            </div>
          </section>
          {rows.map(({ title, items, ranked }) => (
            <section key={title} aria-label={title}>
              <div className="section-head">
                <h2>{title}</h2>
                {!ranked && <b className="year-total">{total.value}</b>}
              </div>
              <ul className="card holding-list">
                {items.map((item, index) => (
                  <HoldingItem
                    key={item.id}
                    item={item}
                    rank={ranked ? index + 1 : undefined}
                    sub={look.className(item.id)}
                    value={value(item.amount)}
                    share={
                      ranked && !inPercent ? shareOf(item.amount) : undefined
                    }
                    onOpen={
                      item.hatched
                        ? undefined
                        : () => open({ kind: 'asset', id: item.id })
                    }
                  />
                ))}
              </ul>
            </section>
          ))}
        </>
      ) : (
        <Empty
          icon={<Briefcase />}
          title={say.noHoldingsTitle}
          text={say.noHoldingsText}
          action={<OpenAccount w={w} open={open} id={largestValued(w)} />}
        />
      )}
    </div>
  );
}

// Where saying what it is made of tells the most.
const largestValued = (w: Wealth) =>
  [...investsIn(w)].sort(
    (a, b) => Number(b.marketValue ?? 0) - Number(a.marketValue ?? 0),
  )[0]?.id ?? '';
