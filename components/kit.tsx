'use client';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';
import {
  amountForInput,
  amountSymbol,
  caretFor,
  moneyParts,
  typedAmount,
} from '@/lib/format';
import { languages, t, useLanguage } from '@/lib/i18n';
import {
  dragOffset,
  flickVelocity,
  sheetRelease,
  type DragSample,
} from '@/lib/motion';

/* ------------------------------------------------------------------ Sheet
   A bottom sheet on a native <dialog>: the browser gives focus trapping, the
   top layer and Escape for free. Drag the grip or the header down (or tap
   outside) to close: the sheet follows the finger and, on release, closes
   past a distance or on a flick, or springs back. */
export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  locked = false,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  // While saving, the sheet refuses to close so a request is never orphaned.
  locked?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    y: number;
    dy: number;
    height: number;
    samples: DragSample[];
  } | null>(null);
  const titleId = useId();
  const close = () => {
    if (!locked) onClose();
  };
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      delete dialog.dataset.closing;
      // Reopened mid-close after a drag: start from rest, not where it was let go.
      if (panel.current) panel.current.style.transform = '';
      dialog.style.removeProperty('--drag');
      if (!dialog.open) dialog.showModal();
      return;
    }
    if (!dialog.open) return;
    dialog.dataset.closing = '';
    const timer = setTimeout(() => {
      dialog.close();
      delete dialog.dataset.closing;
      if (panel.current) panel.current.style.transform = '';
      dialog.style.removeProperty('--drag');
    }, 220);
    return () => clearTimeout(timer);
  }, [open]);

  // A tap on the backdrop lands on the dialog itself, outside the panel.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const outside = (event: MouseEvent) => {
      if (event.target === dialog) closeRef.current();
    };
    dialog.addEventListener('click', outside);
    return () => dialog.removeEventListener('click', outside);
  }, []);

  function onPointerDown(event: React.PointerEvent) {
    if (locked || event.button !== 0 || !panel.current) return;
    drag.current = {
      y: event.clientY,
      dy: 0,
      height: panel.current.offsetHeight || 1,
      samples: [{ y: event.clientY, t: event.timeStamp }],
    };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }
  function onPointerMove(event: React.PointerEvent) {
    const current = drag.current;
    if (!current || !panel.current) return;
    const dy = dragOffset(event.clientY - current.y);
    current.dy = dy;
    current.samples.push({ y: event.clientY, t: event.timeStamp });
    if (current.samples.length > 24) current.samples.shift();
    panel.current.style.transition = 'none';
    panel.current.style.transform = `translateY(${dy}px)`;
    // The backdrop lightens as the sheet goes, read by ::backdrop in CSS.
    ref.current?.style.setProperty(
      '--drag',
      String(Math.min(1, Math.max(0, dy) / current.height)),
    );
  }
  function onPointerUp(event: React.PointerEvent) {
    const current = drag.current;
    if (!current || !panel.current) return;
    drag.current = null;
    panel.current.style.transition = '';
    const decision = sheetRelease({
      dy: current.dy,
      velocity: flickVelocity(current.samples, event.timeStamp),
      height: current.height,
    });
    // Closing carries on from where the finger let go (sheet-out in CSS).
    if (decision === 'close' && !locked) onClose();
    else {
      panel.current.style.transform = '';
      ref.current?.style.removeProperty('--drag');
    }
  }

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={titleId}
      onCancel={(event) => {
        // A file picker closed without a choice sends its own cancel up here.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      }}
    >
      <div className="sheet-panel" ref={panel}>
        <div
          className="sheet-grip"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <span aria-hidden="true" />
          <header className="sheet-head">
            <div>
              <h2 id={titleId}>{title}</h2>
              {subtitle && <p>{subtitle}</p>}
            </div>
            <button
              type="button"
              className="icon-btn"
              aria-label={t().common.close}
              disabled={locked}
              onClick={close}
              onPointerDown={(event) => event.stopPropagation()}
            >
              <X />
            </button>
          </header>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </dialog>
  );
}

/* ------------------------------------------------------------------ Money
   Euros big, cents small: the figure reads at a glance. */
export function Money({
  value,
  className,
}: {
  value: number;
  className?: string;
}) {
  const parts = moneyParts(value);
  return (
    <span className={className ? `money ${className}` : 'money'}>
      {parts.whole}
      <small>
        {parts.cents}
        {parts.symbol}
      </small>
    </span>
  );
}

/* ------------------------------------------------------------------ Chips
   Single choice as tappable chips; no dropdowns on a phone. */
export type ChipOption = {
  id: string;
  label: string;
  sub?: string;
  color?: string;
  hatched?: boolean;
  // Holds less than the amount asked for.
  short?: boolean;
};
export function Chip({
  option,
  pressed,
  onPick,
}: {
  option: ChipOption;
  pressed: boolean;
  onPick: (id: string) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className="chip"
      data-short={option.short || undefined}
      style={option.color ? { ['--c' as string]: option.color } : undefined}
      onClick={() => onPick(option.id)}
    >
      {option.color && <i className={option.hatched ? 'dot hatched' : 'dot'} />}
      <span>
        {option.label}
        {option.sub && <small>{option.sub}</small>}
      </span>
    </button>
  );
}

export function Chips({
  label,
  hint,
  options,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  options: ChipOption[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <fieldset className="field">
      <legend className="field-label">{label}</legend>
      <div className="chips">
        {options.map((option) => (
          <Chip
            key={option.id || 'none'}
            option={option}
            pressed={value === option.id}
            onPick={onChange}
          />
        ))}
      </div>
      {hint && <small className="field-hint">{hint}</small>}
    </fieldset>
  );
}

/* ------------------------------------------------------------------ Segmented */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  const index = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  return (
    <fieldset
      className="segmented"
      aria-label={label}
      style={{
        ['--n' as string]: options.length,
        ['--i' as string]: index,
      }}
    >
      <span className="segmented-thumb" aria-hidden="true" />
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}

// Each language under its own name, so a person can find theirs in any.
export function LanguageSwitch() {
  const [language, setLanguage] = useLanguage();
  return (
    <Segmented
      label={t().settings.language}
      options={languages}
      value={language}
      onChange={setLanguage}
    />
  );
}

/* ------------------------------------------------------------------ Fields */
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <small className="field-hint">{hint}</small>}
    </label>
  );
}

// A large, keyboard-friendly amount entry. It groups the digits as they are
// typed, in the language's way; callers parse the text with parseAmount.
// `hero`: the amount is what the sheet is about, so it is drawn big and
// centred. `compact`: one of several in a list, beside a name that says what
// it is, so its label is only read out.
export function AmountInput({
  value,
  onChange,
  focusOnMount,
  label = t().common.amount,
  name,
  hero = false,
  compact = false,
}: {
  value: string;
  onChange: (raw: string) => void;
  focusOnMount?: boolean;
  label?: string;
  name?: string;
  hero?: boolean;
  compact?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  useEffect(() => {
    if (!focusOnMount) return;
    // After the sheet animation, so the keyboard does not fight it.
    const timer = setTimeout(() => ref.current?.focus(), 260);
    return () => clearTimeout(timer);
  }, [focusOnMount]);
  // Regrouping rewrites the text: put the caret back among the same digits.
  useLayoutEffect(() => {
    const input = ref.current;
    if (caret.current === null || !input) return;
    if (document.activeElement === input)
      input.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [value]);
  const { symbol, before } = amountSymbol();
  const sign = <span aria-hidden="true">{symbol}</span>;
  return (
    <label
      className={
        hero
          ? 'amount amount-lead'
          : compact
            ? 'amount amount-compact'
            : 'amount'
      }
    >
      <span className={compact ? 'sr-only' : 'field-label'}>{label}</span>
      <span className="amount-box">
        {before && sign}
        <input
          ref={ref}
          name={name}
          inputMode="decimal"
          enterKeyHint="done"
          autoComplete="off"
          placeholder={amountForInput(0)}
          value={value}
          onChange={(event) => {
            const raw = event.target.value;
            const shown = typedAmount(raw);
            caret.current = caretFor(
              raw,
              event.target.selectionStart ?? raw.length,
              shown,
            );
            onChange(shown);
          }}
          style={{ ['--len' as string]: Math.max(4, value.length || 4) }}
        />
        {!before && sign}
      </span>
    </label>
  );
}

/* ------------------------------------------------------------------ Ring */
export function Ring({
  value,
  color = 'var(--accent)',
  size = 44,
  children,
}: {
  value: number; // 0..100
  color?: string;
  size?: number;
  children?: ReactNode;
}) {
  const r = 16;
  const length = 2 * Math.PI * r;
  const share = Math.max(0, Math.min(100, value));
  return (
    <span
      className="progress-ring"
      style={{ width: size, height: size, ['--c' as string]: color }}
    >
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r={r} className="ring-track" />
        {/* A round cap on an empty arc would draw a lone dot. */}
        {share > 0 && (
          <circle
            cx="20"
            cy="20"
            r={r}
            className="ring-fill"
            style={{
              stroke: color,
              strokeDasharray: `${(share / 100) * length} ${length}`,
            }}
          />
        )}
      </svg>
      {children && <span className="progress-ring-label">{children}</span>}
    </span>
  );
}

/* ------------------------------------------------------------------ Switch */
export function Switch({
  checked,
  onChange,
  labelledBy,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  labelledBy: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      className="switch"
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

/* ------------------------------------------------------------------ Empty */
export function Empty({
  icon,
  title,
  text,
  action,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">{icon}</span>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}

// Rows standing in for a list that is on its way.
export function SkeletonList({ rows = 3 }: { rows?: number }) {
  return (
    <div className="card list" aria-busy="true" aria-label={t().common.loading}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="skeleton row" />
      ))}
    </div>
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="alert">
      {children}
    </p>
  );
}
