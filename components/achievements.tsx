'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ImageOff,
  ImagePlus,
  Trash2,
  Trophy,
  Undo2,
} from 'lucide-react';
import {
  categoryChips,
  Footer,
  type FlowProps,
  type Open,
} from '@/components/flows';
import {
  Alert,
  AmountInput,
  Chips,
  Empty,
  Field,
  Money,
  SkeletonList,
  Switch,
} from '@/components/kit';
import { amountForInput, day, money, parseAmount, today } from '@/lib/format';
import { t } from '@/lib/i18n';
import { currentPhotos } from '@/lib/photos';
import type { Category, CompletedGoal } from '@/lib/types';
import { useNeed, type Wealth } from '@/lib/use-wealth';

/*
 * Goals already spent: the form that marks one, the Achieved view of the
 * Buckets tab, and the sheet of one goal with its photos.
 */

// The server refuses the next one.
export const MAX_PHOTOS = 10;

// What the goal cost: what was spent, or its amount when no expense says.
export const costOf = (goal: CompletedGoal) =>
  Number(goal.spentAmount ?? goal.goalAmount);

/* ================================================================== Mark as spent */
export function CompleteGoal({ w, open, id }: FlowProps & { id: string }) {
  // Kept up to date from here, so the goal's sheet has it once saved.
  useNeed(w, 'completed');
  const live = w.goals.find((item) => item.id === id);
  // Once saved, the goal is no longer among the open ones.
  const [goal] = useState(live);
  const [saving, setSaving] = useState(false);
  const bucket = w.buckets.find((item) => item.id === goal?.bucketId);
  const balance = Number(bucket?.currentAmount ?? 0);
  const [recorded, setRecorded] = useState(balance <= 0);
  const [raw, setRaw] = useState(() => {
    const most = Math.min(Number(goal?.goalAmount ?? 0), balance);
    return most > 0 ? amountForInput(most) : '';
  });
  const [date, setDate] = useState(today);
  const [category, setCategory] = useState<Category>('OTHER');
  const say = t().completeGoal;
  if (!goal || !bucket || (!live && !saving))
    return <p className="footnote">{say.gone}</p>;

  const amount = parseAmount(raw);
  const short =
    balance <= 0
      ? say.empty(bucket.name)
      : Number(amount) > balance
        ? say.onlyHas(bucket.name, money(balance))
        : '';
  const todo =
    !recorded && !amount
      ? say.missingAmount
      : !date || date > today()
        ? say.missingDate
        : '';
  const blocked = Boolean(todo) || (!recorded && Boolean(short));
  const left = balance - Number(amount);
  const account = w.data.accounts.find((item) => item.id === bucket.accountId);

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked || saving) return;
    setSaving(true);
    const ok = await w.completeGoal(id, {
      completedOn: date,
      ...(recorded ? {} : { expense: { amount, category } }),
    });
    if (ok) open({ kind: 'achievement', id, fresh: true });
    else setSaving(false);
  }

  return (
    <form className="flow" onSubmit={submit}>
      <div className="toggle-row">
        <span>
          <b id="goal-recorded">{say.recorded}</b>
          <small>{say.recordedHint}</small>
        </span>
        <Switch
          labelledBy="goal-recorded"
          checked={recorded}
          onChange={setRecorded}
        />
      </div>
      {!recorded && (
        <>
          <AmountInput hero label={say.howMuch} value={raw} onChange={setRaw} />
          {short && (
            <p className="field-hint out" role="alert">
              {short}
            </p>
          )}
        </>
      )}
      <Field label={say.when}>
        <input
          type="date"
          className="input"
          required
          max={today()}
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </Field>
      {!recorded && (
        <Chips
          label={t().common.category}
          options={categoryChips('EXPENSE')}
          value={category}
          onChange={(next) => setCategory(next as Category)}
        />
      )}
      {!blocked && (
        <p className="preview" data-label={t().movementForm.whatHappens}>
          {recorded
            ? say.noMoney
            : t().movement.expenseFromBucket(
                money(amount),
                account?.name ?? '',
                bucket.name,
              )}{' '}
          {!recorded && left > 0 && (
            <>{say.staysIn(money(left), bucket.name)} </>
          )}
          {say.goesToAchieved}
        </p>
      )}
      {w.error && <Alert>{w.error}</Alert>}
      <Footer>
        <button
          type="submit"
          className="btn primary wide"
          disabled={w.busy || blocked}
        >
          {w.busy ? (
            t().common.saving
          ) : todo ? (
            todo
          ) : (
            <>
              <Check /> {say.submit}
            </>
          )}
        </button>
      </Footer>
    </form>
  );
}

/* ================================================================== Photo */
// One photo, asked for only once it nears the screen: in server mode the
// first look downloads it. A placeholder stands in when it cannot be had, and
// it is asked for again when the connection is back. With no `alt` it is
// decoration.
export function GoalPhoto({
  w,
  goalId,
  photoId,
  alt = '',
}: {
  w: Wealth;
  goalId: string;
  photoId: string;
  alt?: string;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(
    () => typeof IntersectionObserver === 'undefined',
  );
  // undefined while it is on its way, null when there is none to show.
  const [src, setSrc] = useState<string | null>();
  const offline = w.sync.state === 'offline';
  const found = typeof src === 'string';
  useEffect(() => {
    if (near || !box.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { rootMargin: '200px' },
    );
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [near]);
  useEffect(() => {
    if (!near || found) return;
    let current = true;
    void currentPhotos()
      .src(goalId, photoId)
      // Deleted on another device meanwhile, or a server in trouble.
      .catch(() => null)
      .then((next) => {
        if (current) setSrc(next);
      });
    return () => {
      current = false;
    };
  }, [near, found, offline, goalId, photoId]);
  return (
    <span
      ref={box}
      className="photo"
      data-state={found ? 'shown' : src === null ? 'none' : 'loading'}
    >
      {found ? (
        <img src={src} alt={alt} />
      ) : (
        src === null && (
          <span className="photo-none">
            <ImageOff aria-hidden="true" />
            {alt && (
              <small>
                {offline
                  ? t().achieved.photoOffline
                  : t().achieved.photoMissing}
              </small>
            )}
          </span>
        )
      )}
    </span>
  );
}

/* ================================================================== Achieved view */
export function AchievedList({ w, open }: { w: Wealth; open: Open }) {
  useNeed(w, 'completed');
  if (!w.loaded.completed && !w.completedError)
    return <SkeletonList rows={3} />;
  return (
    <>
      {w.completedError && <p className="alert">{w.completedError}</p>}
      {w.completed.length ? (
        <ul className="achieved-grid">
          {w.completed.map((goal) => (
            <li key={goal.id}>
              <button
                type="button"
                className="achieved-card"
                onClick={() => open({ kind: 'achievement', id: goal.id })}
              >
                <span className="achieved-cover">
                  {goal.photos.length ? (
                    <GoalPhoto
                      key={goal.photos[0]}
                      w={w}
                      goalId={goal.id}
                      photoId={goal.photos[0]}
                    />
                  ) : (
                    <Trophy aria-hidden="true" />
                  )}
                </span>
                <span className="achieved-text">
                  <b>{goal.bucketName}</b>
                  <Money value={costOf(goal)} />
                  <small>{day(goal.completedOn)}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        !w.completedError && (
          <Empty
            icon={<Trophy />}
            title={t().achieved.emptyTitle}
            text={t().achieved.emptyText}
          />
        )
      )}
    </>
  );
}

/* ================================================================== One achievement */
export function AchievementSheet({
  w,
  close,
  id,
  fresh = false,
}: FlowProps & { id: string; fresh?: boolean }) {
  useNeed(w, 'completed');
  // What the person is being asked to confirm, if anything.
  const [asking, setAsking] = useState<'reopen' | 'delete'>();
  const goal = w.completed.find((item) => item.id === id);
  // The form that had the focus is gone: what it led to is read out instead.
  const cheer = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (fresh) cheer.current?.focus();
  }, [fresh]);
  const say = t().achieved;
  if (!goal && w.completedError) return <Alert>{w.completedError}</Alert>;
  if (!goal && !w.loaded.completed) return <SkeletonList rows={2} />;
  if (!goal) return <p className="footnote">{say.gone}</p>;

  return (
    <div className="flow">
      <div className="detail-hero center">
        <span className="achieved-mark" aria-hidden="true">
          <Trophy />
        </span>
        {fresh && (
          <h3 ref={cheer} tabIndex={-1} className="achieved-cheer">
            {say.congratulations}
          </h3>
        )}
        <Money value={costOf(goal)} className="detail-figure" />
        {fresh && <p>{say.congratulationsHint}</p>}
      </div>

      <Photos w={w} goal={goal} />
      {!asking && w.error && <Alert>{w.error}</Alert>}

      <dl className="facts">
        <div>
          <dt>{say.on}</dt>
          <dd>{day(goal.completedOn)}</dd>
        </div>
        {goal.spentAmount !== null && (
          <div>
            <dt>{say.spent}</dt>
            <dd>{money(goal.spentAmount)}</dd>
          </div>
        )}
        <div>
          <dt>{say.goal}</dt>
          <dd>{money(goal.goalAmount)}</dd>
        </div>
        <div>
          <dt>{say.bucket}</dt>
          <dd>
            {goal.bucketArchived
              ? say.archivedBucket(goal.bucketName)
              : goal.bucketName}
          </dd>
        </div>
      </dl>

      {asking ? (
        <section className="block danger-zone">
          <p className="field-hint">
            {asking === 'delete'
              ? say.deleteWarning
              : goal.spentAmount === null
                ? say.reopenNoMoney(goal.bucketName)
                : say.reopenWarning(money(goal.spentAmount), goal.bucketName)}
          </p>
          {w.error && <Alert>{w.error}</Alert>}
          <div className="btn-row">
            <button
              type="button"
              className="btn ghost"
              onClick={() => setAsking(undefined)}
            >
              {t().common.cancel}
            </button>
            <button
              type="button"
              className="btn danger"
              disabled={w.busy}
              onClick={async () => {
                const ok =
                  asking === 'delete'
                    ? await w.deleteGoal(goal.id)
                    : await w.reopenGoal(goal.id);
                if (ok) close();
              }}
            >
              {asking === 'delete' ? (
                <>
                  <Trash2 /> {say.delete}
                </>
              ) : (
                <>
                  <Undo2 /> {say.reopen}
                </>
              )}
            </button>
          </div>
        </section>
      ) : (
        <section className="block danger-zone">
          {/* An archived bucket takes no money back. */}
          {!goal.bucketArchived && (
            <button
              type="button"
              className="btn ghost wide"
              onClick={() => {
                w.setError('');
                setAsking('reopen');
              }}
            >
              <Undo2 /> {say.reopenGoal}
            </button>
          )}
          <button
            type="button"
            className="btn ghost danger wide"
            onClick={() => {
              w.setError('');
              setAsking('delete');
            }}
          >
            <Trash2 /> {say.deleteGoal}
          </button>
        </section>
      )}
    </div>
  );
}

function Photos({ w, goal }: { w: Wealth; goal: CompletedGoal }) {
  const picker = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [leftOut, setLeftOut] = useState(0);
  const [removing, setRemoving] = useState('');
  const say = t().achieved;
  const { photos } = goal;
  const room = Math.max(0, MAX_PHOTOS - photos.length);

  async function add(files: File[]) {
    setLeftOut(Math.max(0, files.length - room));
    setAdding(true);
    await w.addPhotos(goal.id, files.slice(0, room));
    setAdding(false);
  }

  return (
    <section className="block">
      <h3>{say.photos}</h3>
      {photos.length ? (
        <ul className="photo-rail">
          {photos.map((photoId, index) => (
            <li key={photoId}>
              <GoalPhoto
                w={w}
                goalId={goal.id}
                photoId={photoId}
                alt={say.photoOf(index + 1, photos.length, goal.bucketName)}
              />
              <button
                type="button"
                className="icon-btn"
                aria-label={say.removePhoto(index + 1)}
                disabled={w.busy}
                onClick={() => setRemoving(photoId)}
              >
                <Trash2 />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="field-hint">{say.noPhotos}</p>
      )}
      {photos.includes(removing) && (
        <div className="confirm">
          <p>{say.removePhotoWarning(photos.indexOf(removing) + 1)}</p>
          <div className="btn-row">
            <button
              type="button"
              className="btn ghost"
              onClick={() => setRemoving('')}
            >
              {t().common.cancel}
            </button>
            <button
              type="button"
              className="btn danger"
              disabled={w.busy}
              onClick={async () => {
                setLeftOut(0);
                if (await w.removePhoto(goal.id, removing)) setRemoving('');
              }}
            >
              <Trash2 /> {say.remove}
            </button>
          </div>
        </div>
      )}
      {leftOut > 0 && (
        <output className="field-hint">
          {say.photosLeftOut(leftOut, MAX_PHOTOS)}
        </output>
      )}
      {room > 0 ? (
        <button
          type="button"
          className="btn ghost wide"
          disabled={w.busy}
          onClick={() => picker.current?.click()}
        >
          <ImagePlus /> {adding ? say.addingPhotos : say.addPhotos}
        </button>
      ) : (
        !leftOut && <p className="field-hint">{say.photoLimit(MAX_PHOTOS)}</p>
      )}
      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          // Copied first: emptying the field empties its list too. Emptied,
          // the same photo can be picked again.
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          if (files.length) void add(files);
        }}
      />
    </section>
  );
}
