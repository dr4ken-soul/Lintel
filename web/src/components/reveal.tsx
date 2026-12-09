'use client';

import { motion } from 'motion/react';
import type { ReactNode } from 'react';

/** Motion durations, in seconds. Mirrors the CSS motion tokens. */
export const MOTION = {
  fast: 120 / 1000,
  base: 180 / 1000,
  slow: 240 / 1000,
  deliberate: 480 / 1000,
} as const;

/**
 * Reveal wrapper. Motion is a client-only library, so every animated block
 * lives in this client component.
 *
 * The Lintel motion system is always on: there is no reduced-motion branch.
 * Motion is part of the product's voice, so the same 240ms reveal plays for
 * every visitor.
 */
export function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: MOTION.slow, delay, ease: [0.2, 0, 0, 1] }}
    >
      {children}
    </motion.div>
  );
}
