'use client';

import { AnimatePresence, motion } from 'motion/react';
import type { CrossingReceipt } from '@/lib/gno/queries';

export interface CrossingLedgerProps {
  receipts: CrossingReceipt[];
  emptyMessage?: string;
}

/**
 * The Customs Crossing Ledger: every attempted crossing as one ruled line,
 * with the verdict stamped at the end of the row.
 */
export function CrossingLedger({ receipts, emptyMessage = 'No crossing has been recorded yet.' }: CrossingLedgerProps) {
  return (
    <div className="ledger">
      <div className="ledger-row ledger-head" aria-hidden="true">
        <span>Height</span>
        <span>Action</span>
        <span>Recipient</span>
        <span>Amount</span>
        <span className="text-right">Verdict</span>
      </div>

      {receipts.length === 0 ? (
        <p className="py-8 text-[14px] text-[var(--color-ink2)]">{emptyMessage}</p>
      ) : (
        receipts.map((receipt, index) => (
          <article key={`${receipt.id}-${index}`} className="ledger-row" data-testid="ledger-row" data-verdict={receipt.verdict}>
            <span className="ledger-mono text-[var(--color-ink2)]">{receipt.height || 'not available'}</span>
            <span>
              <span className="block text-[14px] font-medium">{receipt.action || 'unknown action'}</span>
              {receipt.clause ? (
                <span className="ledger-mono block text-[var(--color-ink2)]">{receipt.clause}</span>
              ) : null}
            </span>
            <span className="ledger-mono">{receipt.recipient || 'not available'}</span>
            <span className="ledger-mono">{receipt.amount || 'not available'}</span>
            <span className="text-right">
              <span className={receipt.verdict === 'ALLOWED' ? 'stamp stamp-allowed' : 'stamp stamp-halted'}>
                {receipt.verdict}
              </span>
              {receipt.reason ? (
                <span className="ledger-mono mt-2 block text-[var(--color-ink2)]">{receipt.reason}</span>
              ) : null}
            </span>
          </article>
        ))
      )}
    </div>
  );
}

/** One step inside a crossing trace. */
export interface TraceFrame {
  id: string;
  label: string;
  detail: string;
  mono?: boolean;
}

/** One crossing, however it was observed: recorded by the realm or simulated. */
export interface CrossingTrace {
  id: string;
  source: 'realm' | 'simulated';
  frames: TraceFrame[];
  verdict: 'ALLOWED' | 'HALTED';
  verdictCode?: string;
  reason?: string;
  height?: number;
}

export interface CrossingTraceRailProps {
  traces: CrossingTrace[];
  emptyMessage?: string;
  title?: string;
}

/**
 * The Crossing trace rail: the right-hand column that shows how a crossing
 * was judged, frame by frame, with the verdict stamped at the end of the
 * trace. The frames come from the realm (recorded receipts) or from a
 * simulation the operator ran; nothing here is invented.
 */
export function CrossingTraceRail({
  traces,
  emptyMessage = 'No crossing has been traced yet.',
  title = 'Crossing trace',
}: CrossingTraceRailProps) {
  return (
    <aside aria-label={title} className="sheet">
      <div className="sheet-head">
        <div>
          <p className="eyebrow">Trace</p>
          <h2 className="mt-3 font-display text-[24px] leading-tight tracking-[-0.03em]">{title}</h2>
        </div>
        <span className="stamp stamp-muted">{traces.length} traced</span>
      </div>

      {traces.length === 0 ? (
        <p className="px-6 py-8 text-[14px] leading-relaxed text-[var(--color-ink2)]">{emptyMessage}</p>
      ) : (
        <div className="sheet-body">
          <AnimatePresence initial={false}>
            {traces.map((trace) => (
              <motion.article
                key={trace.id}
                className="border-t border-[var(--color-rule)] px-6 py-5 first:border-t-0"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.48, ease: [0.2, 0, 0, 1] }}
                data-testid="trace-rail-item"
                data-verdict={trace.verdict}
              >
                <div className="flex items-start justify-between gap-4">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                    {trace.source === 'realm' ? 'Recorded on chain' : 'Simulated dry-run'}
                  </p>
                  <motion.span
                    className={trace.verdict === 'ALLOWED' ? 'stamp stamp-allowed' : 'stamp stamp-halted'}
                    initial={{ opacity: 0, scale: 0.94 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                  >
                    {trace.verdict}
                  </motion.span>
                </div>

                <ol className="mt-4 space-y-3">
                  {trace.frames.map((frame) => (
                    <li key={frame.id} className="border-l border-[var(--color-rule)] pl-3">
                      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                        {frame.label}
                      </p>
                      <p className={frame.mono ? 'ledger-mono mt-1' : 'mt-1 text-[14px] leading-relaxed'}>
                        {frame.detail}
                      </p>
                    </li>
                  ))}
                </ol>

                {trace.verdictCode ? (
                  <p className="ledger-mono mt-4 text-[var(--color-halt)]">{trace.verdictCode}</p>
                ) : null}
                {trace.reason ? (
                  <p className="mt-2 text-[13px] leading-relaxed text-[var(--color-ink2)]">{trace.reason}</p>
                ) : null}
                {trace.height ? (
                  <p className="ledger-mono mt-3 text-[var(--color-ink2)]">height {trace.height}</p>
                ) : null}
              </motion.article>
            ))}
          </AnimatePresence>
        </div>
      )}
    </aside>
  );
}
