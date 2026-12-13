'use client';
import { useEffect, useRef, useState } from 'react';
import { Money } from '@/components/kit';

// Counts from the previous value to the new one so balance changes are visible.
// The first paint shows the value as is: counting up from zero on every visit
// would flash the real figure, drop to zero and climb back.
export function AnimatedAmount({
  value,
  className,
}: {
  value: number;
  className?: string;
}) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    from.current = value;
    if (
      start === value ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      const frame = requestAnimationFrame(() => setShown(value));
      return () => cancelAnimationFrame(frame);
    }
    const began = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - began) / 900);
      const eased = 1 - (1 - t) ** 4;
      setShown(start + (value - start) * eased);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <Money value={shown} className={className} />;
}
