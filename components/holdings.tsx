'use client';
import { useState } from 'react';
import { AlertTriangle, PieChart, Plus, X } from 'lucide-react';
import type { Open } from '@/components/flows';
import { Alert, AmountInput, Chips, Field } from '@/components/kit';
import { AllocationBar, type Segment } from '@/components/parts';
import { day, money, percent, today } from '@/lib/format';
import {
  assetColors,
  checkDraft,
  latestOf,
  linesOf,
  newDraft,
  portfolioOf,
  restOf,
  valueOf,
  withoutPart,
  withPart,
  withSum,
  withValue,
  type Draft,
} from '@/lib/holdings';
import { t } from '@/lib/i18n';
import { uuidv7 } from '@/lib/local/schema';
import { OVERFLOW } from '@/lib/palette';
import {
  ASSET_CLASSES,
  type Account,
  type Asset,
  type AssetClass,
  type Valuation,
} from '@/lib/types';
import type { Wealth } from '@/lib/use-wealth';
import { percentText } from '@/lib/year';

/*
 * What an account is invested in: shown in its sheet, and filled in when a
 * value is recorded or corrected.
 */

export const NOT_BROKEN_DOWN = 'rest';

// How an asset reads, by id: its name, its class and its colour. `made` are
// the ones a form has added and not saved yet.
export function assetLook(w: Wealth, made: readonly Asset[] = []) {
  const assets = [...w.assets, ...made];
  const byId = new Map(assets.map((item) => [item.id, item]));
  return {
    color: assetColors(
      portfolioOf(w.data.accounts, w.valuations, assets),
      assets,
    ),
    name: (id: string) => byId.get(id)?.name ?? t().holdings.unknownAsset,
    className: (id: string) => {
      const found = byId.get(id);
      return found ? t().assetClasses[found.assetClass] : '';
    },
  };
}

// A value's assets, then what they leave of it, for a bar or a chart.
export function holdingSegments(
  lines: readonly { assetId: string; value: number }[],
  rest: number,
  look: ReturnType<typeof assetLook>,
): Segment[] {
  return [
    ...lines.map((line) => ({
      id: line.assetId,
      name: look.name(line.assetId),
      amount: line.value,
      color: look.color(line.assetId),
    })),
    {
      id: NOT_BROKEN_DOWN,
      name: t().holdings.notBrokenDown,
      amount: rest,
      color: OVERFLOW,
      hatched: true,
    },
  ];
}

/* ================================================================== In the account's sheet */
export function InvestedIn({
  w,
  open,
  account,
  valuation,
}: {
  w: Wealth;
  open: Open;
  account: Account;
  valuation: Valuation;
}) {
  const say = t().holdings;
  const correct = () =>
    open({ kind: 'valuation', accountId: account.id, id: valuation.id });
  if (!valuation.lines.length)
    return (
      <button type="button" className="card nudge subtle" onClick={correct}>
        <span className="nudge-icon">
          <PieChart />
        </span>
        <span>
          <b>{say.say}</b>
          <small>{say.sayHint}</small>
        </span>
      </button>
    );
  const look = assetLook(w);
  const value = Number(valuation.value);
  const segments = holdingSegments(
    valuation.lines,
    restOf(value, valuation.lines),
    look,
  );
  const share = (amount: number) => percentText(percent(amount, value));
  return (
    <section className="block" aria-labelledby="invested-in">
      <div className="block-head">
        <h3 id="invested-in">{say.title}</h3>
        <small className="holding-date">
          {say.asOf(day(valuation.valuedAt))}
        </small>
      </div>
      <div aria-hidden="true">
        <AllocationBar segments={segments} />
      </div>
      <ul className="card holding-list">
        {segments
          .filter((item) => item.amount > 0)
          .map((item) => (
            <HoldingItem
              key={item.id}
              item={item}
              sub={look.className(item.id)}
              value={money(item.amount)}
              share={share(item.amount)}
              onOpen={
                item.hatched
                  ? undefined
                  : () => open({ kind: 'asset', id: item.id })
              }
            />
          ))}
      </ul>
    </section>
  );
}

// An asset and its value, or what is not broken down.
export function HoldingItem({
  item,
  sub,
  value,
  share,
  rank,
  onOpen,
}: {
  item: Segment;
  sub?: string;
  value: string;
  share?: string;
  rank?: number;
  onOpen?: () => void;
}) {
  const content = (
    <>
      {rank !== undefined && <b className="holding-rank">{rank}</b>}
      <i
        className={item.hatched ? 'dot hatched' : 'dot'}
        style={{ ['--c' as string]: item.color }}
      />
      <span className="holding-name">
        <span>{item.name}</span>
        {sub && <small>{sub}</small>}
      </span>
      <span className="holding-value">
        <b>{value}</b>
        {share && <small>{share}</small>}
      </span>
    </>
  );
  return (
    <li>
      {onOpen ? (
        <button type="button" className="holding" onClick={onOpen}>
          {content}
        </button>
      ) : (
        <div className="holding">{content}</div>
      )}
    </li>
  );
}

/* ================================================================== Saying what a value is made of */
export function BreakdownFields({
  w,
  label,
  draft,
  onChange,
  made,
  onMade,
  focusOnMount,
}: {
  w: Wealth;
  label: string;
  draft: Draft;
  onChange: (draft: Draft) => void;
  // Assets the form has added, which are saved with the value.
  made: readonly Asset[];
  onMade: (assets: Asset[]) => void;
  focusOnMount?: boolean;
}) {
  const say = t().holdings;
  const [adding, setAdding] = useState(false);
  // The asset just added, whose amount comes next.
  const [added, setAdded] = useState('');
  const look = assetLook(w, made);
  const figures = checkDraft(draft);
  const used = new Set(draft.parts.map((part) => part.assetId));
  const pick = (id: string) => {
    onChange(withPart(draft, id, ''));
    setAdded(id);
    setAdding(false);
  };
  return (
    <>
      <AmountInput
        label={label}
        value={draft.value}
        onChange={(raw) => onChange(withValue(draft, raw))}
        focusOnMount={focusOnMount}
      />
      {draft.parts.length > 0 && (
        <fieldset className="field">
          <legend className="field-label">{say.assets}</legend>
          <ul className="card part-list">
            {draft.parts.map(({ assetId, raw }) => (
              <li key={assetId}>
                <i
                  className="dot"
                  style={{ ['--c' as string]: look.color(assetId) }}
                />
                <span className="holding-name">
                  <span>{look.name(assetId)}</span>
                  <small>{look.className(assetId)}</small>
                </span>
                <AmountInput
                  compact
                  label={say.valueOf(look.name(assetId))}
                  value={raw}
                  onChange={(next) => onChange(withPart(draft, assetId, next))}
                  focusOnMount={added === assetId}
                />
                <button
                  type="button"
                  className="icon-btn small"
                  aria-label={say.remove(look.name(assetId))}
                  onClick={() => onChange(withoutPart(draft, assetId))}
                >
                  <X />
                </button>
              </li>
            ))}
            <li className="part-rest">
              <i
                className="dot hatched"
                style={{ ['--c' as string]: OVERFLOW }}
              />
              <span className="holding-name">{say.notBrokenDown}</span>
              <output>{money(figures.rest / 100)}</output>
            </li>
          </ul>
          <small className="field-hint">{say.assetsHint}</small>
        </fieldset>
      )}
      {figures.over > 0 && (
        <div className="field-hint warn" role="alert">
          <AlertTriangle aria-hidden="true" />
          <span>
            {say.over(money(figures.sum / 100), money(figures.over / 100))}{' '}
            <button
              type="button"
              className="text-btn inline"
              onClick={() => onChange(withSum(draft))}
            >
              {say.takeSum(money(figures.sum / 100))}
            </button>
          </span>
        </div>
      )}
      {adding ? (
        <AssetPicker
          assets={[...w.assets, ...made].filter((item) => !used.has(item.id))}
          onPick={pick}
          onCreate={(asset) => {
            onMade([...made, asset]);
            pick(asset.id);
          }}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <button
          type="button"
          className="text-btn"
          onClick={() => setAdding(true)}
        >
          <Plus /> {draft.parts.length ? say.add : say.split}
        </button>
      )}
    </>
  );
}

const SUGGESTED = 8;
const focusOnce = (node: HTMLInputElement | null) => node?.focus();
const plain = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();

// The assets there are, narrowed by what is typed, and a new one by that name.
function AssetPicker({
  assets,
  onPick,
  onCreate,
  onCancel,
}: {
  assets: Asset[];
  onPick: (id: string) => void;
  onCreate: (asset: Asset) => void;
  onCancel: () => void;
}) {
  const say = t().holdings;
  const [name, setName] = useState('');
  const [assetClass, setAssetClass] = useState<AssetClass>('FUND');
  const wanted = plain(name);
  const found = assets.filter((item) => plain(item.name).includes(wanted));
  const same = found.find((item) => plain(item.name) === wanted);
  const create = () =>
    onCreate({ id: uuidv7(), name: name.trim(), assetClass });
  return (
    <div className="nested">
      <Field label={say.search}>
        <input
          className="input"
          maxLength={255}
          autoComplete="off"
          placeholder={say.searchPlaceholder}
          // The person has just asked to add one.
          ref={focusOnce}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            // Enter adds the asset rather than saving the form around it.
            if (event.key !== 'Enter') return;
            event.preventDefault();
            if (same) onPick(same.id);
            else if (wanted) create();
          }}
        />
      </Field>
      {found.length > 0 && (
        <Chips
          label={say.yours}
          options={found.slice(0, SUGGESTED).map((item) => ({
            id: item.id,
            label: item.name,
            sub: t().assetClasses[item.assetClass],
          }))}
          value=""
          onChange={onPick}
        />
      )}
      {wanted && (
        <Chips
          label={say.classOfNew}
          options={ASSET_CLASSES.map((id) => ({
            id,
            label: t().assetClasses[id],
          }))}
          value={assetClass}
          onChange={(id) => setAssetClass(id as AssetClass)}
        />
      )}
      <div className="btn-row">
        <button type="button" className="btn ghost" onClick={onCancel}>
          {t().common.cancel}
        </button>
        {wanted && (
          <button type="button" className="btn primary" onClick={create}>
            <span className="clip">{say.create(name.trim())}</span>
          </button>
        )}
      </div>
    </div>
  );
}
/* ================================================================== Recording a value */
export function RecordValue({
  w,
  open,
  account,
  focusOnMount,
}: {
  w: Wealth;
  open: Open;
  account: Account;
  focusOnMount?: boolean;
}) {
  const valuations = w.valuations[account.id] ?? [];
  // None until the person changes something: until then the form is the last
  // value's assets, whenever that arrives.
  const [changed, setChanged] = useState<Draft | null>(null);
  const [made, setMade] = useState<Asset[]>([]);
  const [date, setDate] = useState(today());
  const [asked, setAsked] = useState(false);
  const draft = changed ?? newDraft(latestOf(valuations));
  const taken =
    (changed || draft.parts.length > 0) &&
    valuations.find((item) => item.valuedAt === date);

  async function record(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!checkDraft(draft).ready) return;
    const lines = linesOf(draft);
    const named = new Set(lines.map((line) => line.assetId));
    const saved = await w.recordValuation(
      account.id,
      {
        value: valueOf(draft),
        valuedAt: date,
        ...(lines.length ? { lines } : {}),
      },
      made
        .filter((asset) => named.has(asset.id))
        .map(({ id, name, assetClass }) => ({ id, name, assetClass })),
    );
    if (!saved) return;
    setChanged(null);
    setMade([]);
    setAsked(false);
  }

  // The same assets are listed just above, so the form waits to be asked for.
  if (draft.parts.length > 0 && !changed && !asked)
    return (
      <button
        type="button"
        className="btn ghost wide"
        onClick={() => setAsked(true)}
      >
        <Plus /> {t().holdings.recordNew}
      </button>
    );
  return (
    <form className="inline-form" onSubmit={record}>
      <BreakdownFields
        w={w}
        label={t().accountSheet.worthToday}
        draft={draft}
        onChange={setChanged}
        made={made}
        onMade={setMade}
        focusOnMount={focusOnMount || asked}
      />
      {draft.parts.length > 0 && (
        <button
          type="button"
          className="text-btn"
          onClick={() => setChanged({ ...draft, parts: [], typed: true })}
        >
          <X /> {t().holdings.onlyTotal}
        </button>
      )}
      {taken && (
        <p className="field-hint warn">
          <AlertTriangle aria-hidden="true" />
          <span>
            {t().errors.refused.valuationExists}{' '}
            <button
              type="button"
              className="text-btn inline"
              onClick={() =>
                open({
                  kind: 'valuation',
                  accountId: account.id,
                  id: taken.id,
                })
              }
            >
              {t().holdings.correct}
            </button>
          </span>
        </p>
      )}
      {w.error && <Alert>{w.error}</Alert>}
      <div className="inline-form-row">
        <input
          type="date"
          className="input"
          aria-label={t().accountSheet.valueDate}
          required
          max={today()}
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
        <button
          type="submit"
          className="btn primary"
          disabled={w.busy || !checkDraft(draft).ready || Boolean(taken)}
        >
          {t().accountSheet.record}
        </button>
      </div>
      <small className="field-hint">{t().accountSheet.recordHint}</small>
    </form>
  );
}
