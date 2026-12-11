'use client';

import { useEffect, useRef, useState } from 'react';

export interface CountUpProps {
  value: number;
  /** Animation duration in milliseconds. */
  durationMs?: number;
  className?: string;
  /** Render an exact integer without a thousands separator. */
  format?: (value: number) => string;
}

const DEFAULT_DURATION_MS = 480;

function easeOutCubic(value: number): number {
  return 1 - Math.pow(1 - value, 3);
}

/**
 * Animates a numeric metric from zero to its final value.
 *
 * The final value is exposed through aria-label and data-value so assistive
 * technology and tests never receive a partial number. The visible number is
 * decorative animation of an already-known live reading.
 */
export function CountUp({
  value,
  durationMs = DEFAULT_DURATION_MS,
  className,
  format = (current) => current.toLocaleString('en-US', { maximumFractionDigits: 20 }),
}: CountUpProps) {
  const safeValue = Number.isFinite(value) ? value : null;
  const [displayValue, setDisplayValue] = useState(0);
  const previousValue = useRef(0);

  useEffect(() => {
    if (durationMs <= 0 || typeof window === 'undefined') {
      previousValue.current = safeValue ?? 0;
      setDisplayValue(safeValue ?? 0);
      return;
    }

    const from = previousValue.current;
    const to = safeValue ?? 0;
    previousValue.current = to;

    if (from === to) {
      setDisplayValue(to);
      return;
    }

    let frame = 0;
    let startedAt: number | null = null;
    const tick = (timestamp: number) => {
      if (startedAt === null) startedAt = timestamp;
      const progress = Math.min(1, (timestamp - startedAt) / durationMs);
      setDisplayValue(from + (to - from) * easeOutCubic(progress));
      if (progress < 1) frame = window.requestAnimationFrame(tick);
    };

    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [durationMs, safeValue]);

  return (
    <span
      className={className}
      aria-label={safeValue === null ? 'not available' : format(safeValue)}
      data-testid="count-up"
      data-value={safeValue === null ? 'unavailable' : safeValue}
    >
      {safeValue === null ? 'not available' : format(displayValue)}
    </span>
  );
}
