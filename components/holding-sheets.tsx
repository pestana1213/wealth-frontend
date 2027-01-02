'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Footer,
  Redoing,
  saveEdit,
  useSaved,
  type FlowProps,
} from '@/components/flows';
import { assetLook, BreakdownFields } from '@/components/holdings';
import { Alert, Chips, Field, SkeletonList } from '@/components/kit';
import { day, money } from '@/lib/format';
import { checkDraft, correction, draftOf, latestOf } from '@/lib/holdings';
import { t } from '@/lib/i18n';
import type { Refused } from '@/lib/store/outbox';
import {
  ASSET_CLASSES,
  type Asset,
  type AssetClass,
  type AssetUpdate,
  type Valuation,
  type ValuationUpdate,
} from '@/lib/types';
import { useNeed } from '@/lib/use-wealth';

/*
 * The sheets that change what is recorded already: a value of an account, and
 * an asset's name and class.
 */

/* ================================================================== A value */
export function ValuationSheet({
  accountId,
  id,
  ...props
}: FlowProps & { accountId: string; id: string; redo?: Refused }) {
  const { w } = props;
  useNeed(w, 'valuations', 'assets');
  const valuation = w.valuations[accountId]?.find((item) => item.id === id);
  if (valuation) return <Correction {...props} valuation={valuation} />;
  return w.loaded.valuations ? (
    <p className="footnote">{t().holdings.gone}</p>
  ) : (
    <SkeletonList rows={2} />
  );
}

// The old value is not kept anywhere, so what changes is shown before it is
// saved.
function Correction({
  w,
  open,
  close,
  valuation,
  redo,
}: FlowProps & { valuation: Valuation; redo?: Refused }) {
  const say = t().holdings;
  const asked = redo?.args[2] as ValuationUpdate | undefined;
  const [draft, setDraft] = useState(() =>
    draftOf(asked?.value ?? valuation.value, asked?.lines ?? valuation.lines),
  );
  const [made, setMade] = useState<Asset[]>([]);
  // The value as it was when the person went on to review the change.
  const [reviewed, setReviewed] = useState<Valuation | null>(null);
  const old = reviewed ?? valuation;
  const { accountId, id, valuedAt } = old;
  // Back to the account, where the value now shows.
  const [saved, setSaved] = useSaved(
    redo ? close : () => open({ kind: 'account', id: accountId }),
  );
  const summary = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reviewed) summary.current?.focus();
  }, [reviewed]);
  const look = assetLook(w, made);
  const { body, changes } = correction(old, draft);
  const changed = Object.keys(body).length > 0;
  const date = day(valuedAt);
  const amount = (value: number | null) =>
    value === null ? say.noValue : money(value);

  async function save() {
    if (saved) return;
    const named = new Set(body.lines?.map((line) => line.assetId));
    const done = await saveEdit(w, redo, body, (replaces) =>
      w.updateValuation(
        accountId,
        id,
        // What was reviewed is what is replaced, or nothing is.
        old.version == null ? body : { ...body, version: old.version },
        made
          .filter((asset) => named.has(asset.id))
          .map(({ id, name, assetClass }) => ({ id, name, assetClass })),
        replaces,
      ),
    );
    if (done) setSaved(t().notices.valueCorrected);
  }

  if (reviewed)
    return (
      <div className="flow">
        <div
          className="correction"
          ref={summary}
          tabIndex={-1}
          aria-live="polite"
        >
          <p className="correction-value">
            {body.value === undefined
              ? say.same(date, money(old.value))
              : say.change(date, money(old.value), money(body.value))}
          </p>
          {changes.length > 0 && (
            <ul>
              {changes.map((item) => (
                <li key={item.assetId}>
                  <i
                    className="dot"
                    style={{ ['--c' as string]: look.color(item.assetId) }}
                  />
                  <span>
                    {say.assetChange(
                      look.name(item.assetId),
                      amount(item.before),
                      amount(item.after),
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <small>{say.replaces}</small>
        </div>
        {w.error && <Alert>{w.error}</Alert>}
        <Footer saved={saved}>
          <div className="btn-row">
            <button
              type="button"
              className="btn ghost"
              onClick={() => setReviewed(null)}
            >
              {t().common.cancel}
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={w.busy}
              onClick={() => void save()}
            >
              {w.busy ? t().common.saving : t().common.save}
            </button>
          </div>
        </Footer>
      </div>
    );

  return (
    <form
      className="flow"
      onSubmit={(event) => {
        event.preventDefault();
        if (!checkDraft(draft).ready) return;
        // Redoing a change that is there already only takes it off the list.
        if (changed) setReviewed(valuation);
        else if (redo) void save();
      }}
    >
      {redo && <Redoing />}
      <p className="field-hint">{say.keepsDate(date)}</p>
      <BreakdownFields
        w={w}
        label={say.value}
        draft={draft}
        onChange={setDraft}
        made={made}
        onMade={setMade}
      />
      {!changed && <p className="field-hint center">{say.nothingChanged}</p>}
      {w.error && <Alert>{w.error}</Alert>}
      <Footer>
        <button
          type="submit"
          className="btn primary wide"
          disabled={w.busy || !checkDraft(draft).ready || (!changed && !redo)}
        >
          {say.review}
        </button>
      </Footer>
    </form>
  );
}

/* ================================================================== An asset */
export function AssetSheet({
  w,
  close,
  id,
  redo,
}: FlowProps & { id: string; redo?: Refused }) {
  useNeed(w, 'assets', 'valuations');
  const asset = w.assets.find((item) => item.id === id);
  if (asset)
    return <AssetEdit key={id} w={w} close={close} asset={asset} redo={redo} />;
  return w.loaded.assets ? (
    <p className="footnote">{t().holdings.assetGone}</p>
  ) : (
    <SkeletonList rows={2} />
  );
}

function AssetEdit({
  w,
  close,
  asset,
  redo,
}: Omit<FlowProps, 'open'> & { asset: Asset; redo?: Refused }) {
  const say = t().holdings;
  const asked = redo?.args[1] as AssetUpdate | undefined;
  const [name, setName] = useState(asked?.name ?? asset.name);
  const [assetClass, setAssetClass] = useState<AssetClass>(
    asked?.assetClass ?? asset.assetClass,
  );
  const [saved, setSaved] = useSaved(close);
  const held = w.data.accounts.flatMap((account) => {
    const latest = latestOf(w.valuations[account.id]);
    const line = latest?.lines.find((item) => item.assetId === asset.id);
    return latest && line
      ? [{ account, value: line.value, on: latest.valuedAt }]
      : [];
  });

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saved) return;
    const body: AssetUpdate = {};
    if (name.trim() !== asset.name) body.name = name.trim();
    if (assetClass !== asset.assetClass) body.assetClass = assetClass;
    if (
      await saveEdit(w, redo, body, (replaces) =>
        w.updateAsset(asset.id, body, replaces),
      )
    )
      setSaved(t().notices.assetUpdated);
  }

  return (
    <form className="flow" onSubmit={submit}>
      {redo && <Redoing />}
      <section className="block">
        <h3>{say.heldIn}</h3>
        {held.length ? (
          <dl className="facts">
            {held.map(({ account, value, on }) => (
              <div key={account.id}>
                <dt>
                  {account.name} · {say.asOf(day(on))}
                </dt>
                <dd>{money(value)}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="field-hint">{say.notHeld}</p>
        )}
      </section>
      <Field label={t().common.name} hint={say.renameHint}>
        <input
          className="input"
          required
          maxLength={255}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Chips
        label={say.class}
        options={ASSET_CLASSES.map((value) => ({
          id: value,
          label: t().assetClasses[value],
        }))}
        value={assetClass}
        onChange={(value) => setAssetClass(value as AssetClass)}
      />
      {w.error && <Alert>{w.error}</Alert>}
      <Footer saved={saved}>
        <button
          type="submit"
          className="btn primary wide"
          disabled={w.busy || !name.trim()}
        >
          {w.busy ? t().common.saving : t().common.save}
        </button>
      </Footer>
    </form>
  );
}
