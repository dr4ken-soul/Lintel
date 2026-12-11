'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import { Dialog } from './dialog';
import { useLintel } from './state-provider';
import { predicateSource, ruleText } from './clause-predicate';
import { STATUTES, type StatuteSummary } from '@/lib/site';
import type { CrossingReceipt, StatuteClause } from '@/lib/gno/queries';
import { ArrowRight, ChevronDown, External, Ledger, Refresh, Statutes } from './icons';
import { CountUp } from './count-up';
import { parseLiveNumericAmount } from '@/lib/onyx/live';

/**
 * A catalog of reference clause examples, with a preview dialog. These rows
 * are not live registrations. The live ledger of the realm is
 * `LivingStatuteLedger` below.
 */
export function StatuteExplorer({ label = 'Reference clauses' }: { label?: string }) {
  const { dispatch } = useLintel();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<StatuteSummary | null>(null);

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="flex items-center gap-2 font-display text-[22px] tracking-[-0.03em]">
          <Statutes className="h-5 w-5" />
          {label}
        </h2>
        <button
          type="button"
          className="btn btn-ghost min-h-[40px] px-4"
          onClick={() => {
            setActive(STATUTES[0] ?? null);
            setOpen(true);
          }}
        >
          Open a statute
        </button>
      </div>

      <ul className="mt-6 grid gap-4 md:grid-cols-3">
        {STATUTES.map((statute) => (
          <li key={statute.slug} className="sheet p-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">{statute.kind}</p>
            <h3 className="font-display mt-2 text-[20px] tracking-[-0.03em]">{statute.name}</h3>
            <p className="mt-2 text-[14px] leading-relaxed text-[var(--color-ink2)]">{statute.summary}</p>
            <p className="ledger-mono mt-4 text-[var(--color-ink2)]">{statute.param}</p>
            <div className="mt-5 flex items-center gap-4">
              <Link href={`/s/${statute.slug}`} className="text-link">
                Open the reference sheet <External className="inline-block h-3.5 w-3.5 align-[-0.1em]" />
              </Link>
              <button
                type="button"
                className="text-[12px] font-medium text-[var(--color-ink2)] underline underline-offset-4"
                onClick={() => {
                  setActive(statute);
                  setOpen(true);
                }}
              >
                Preview
              </button>
            </div>
          </li>
        ))}
      </ul>

      <Dialog
        open={open}
        title={active?.name ?? 'Statute'}
        description={active?.summary}
        onClose={() => {
          setOpen(false);
          dispatch({ type: 'dialog/close' });
        }}
      >
        {active ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 border-y border-[var(--color-rule)] py-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Kind</p>
                <p className="ledger-mono mt-1">{active.kind}</p>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Parameter</p>
                <p className="ledger-mono mt-1">{active.param}</p>
              </div>
            </div>
            <p className="ledger-mono text-[var(--color-ink2)]">Halt code: {active.haltCode}</p>
            <Link href={`/s/${active.slug}`} className="btn w-full">
              Open the living sheet
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : null}
      </Dialog>
    </>
  );
}

export interface LivingStatuteLedgerProps {
  clauses: StatuteClause[];
  receipts: CrossingReceipt[];
  /** Set when the realm could not be read at all. */
  error: string;
  /** Set when the node refuses realm code execution over RPC. */
  codeExecutionDisabled: boolean;
  /** Re-reads the realm and replaces this ledger. */
  onRetry: () => void;
  /** Opens the clause composer. */
  onDraftClause: () => void;
}

function clauseIndex(index: number): string {
  return `§${String(index + 1).padStart(2, '0')}`;
}

/**
 * The Living Statute Ledger: the statute as it stands on chain right now.
 *
 * Every row is one live clause read from the realm. The index numbers the
 * clauses in statute order (§01, §02, …) and a row unfolds in place to show
 * what the clause says, the predicate the realm evaluates, and the receipts
 * that were decided by it.
 */
export function LivingStatuteLedger({
  clauses,
  receipts,
  error,
  codeExecutionDisabled,
  onRetry,
  onDraftClause,
}: LivingStatuteLedgerProps) {
  const [openClauseId, setOpenClauseId] = useState<string | null>(null);

  return (
    <section className="sheet" aria-label="Living Statute Ledger">
      <div className="sheet-head">
        <div>
          <p className="eyebrow">The statute</p>
          <h2 className="mt-3 flex items-center gap-3 font-display text-[clamp(26px,3.4vw,40px)] leading-tight tracking-[-0.03em]">
            <Ledger className="h-7 w-7" />
            Living Statute Ledger
          </h2>
          <p className="sheet-sub">
            The clauses the realm is enforcing right now, in statute order. Open a clause to read the
            rule, the predicate it evaluates, and the crossings it decided.
          </p>
        </div>
        <div className="flex flex-col items-end gap-3">
          <span className={error ? 'stamp stamp-halted' : 'stamp stamp-allowed'}>
            {error ? 'Realm unreadable' : `${clauses.length} clauses live`}
          </span>
          <button type="button" className="btn btn-ghost min-h-[40px] px-4" onClick={onDraftClause}>
            + Draft new clause
          </button>
        </div>
      </div>

      {error ? (
        <div role="alert" className="border-b border-[var(--color-rule)] px-6 py-5">
          <p className="text-[14px] leading-relaxed">
            {codeExecutionDisabled
              ? 'This node runs with rpc.allow_code_execution = false, so the realm statute could not be read over RPC.'
              : `The statute could not be read: ${error}`}
          </p>
          <button type="button" className="btn btn-ghost mt-4 min-h-[38px] px-4" onClick={onRetry}>
            <Refresh className="h-4 w-4" />
            Retry
          </button>
        </div>
      ) : null}

      <div className="sheet-body">
        {clauses.length === 0 && !error ? (
          <p className="px-6 py-8 text-[14px] leading-relaxed text-[var(--color-ink2)]">
            The realm holds no clause yet. Draft one and register it to start the statute.
          </p>
        ) : (
          clauses.map((clause, index) => {
            const key = `${clause.id}-${index}`;
            const open = openClauseId === key;
            const deciding = receipts.filter((receipt) => receipt.clause === clause.id);
            return (
              <article key={key} className="sheet-row" data-testid="ledger-clause" data-clause-id={clause.id}>
                <div className="sheet-index">{clauseIndex(index)}</div>
                <div className="sheet-cell">
                  <button
                    type="button"
                    className="flex w-full flex-wrap items-baseline justify-between gap-3 text-left"
                    aria-expanded={open}
                    onClick={() => setOpenClauseId(open ? null : key)}
                  >
                    <span className="flex items-center gap-2 font-display text-[19px] tracking-[-0.02em]">
                      <ChevronDown
                        className={`h-4 w-4 transition-transform duration-[var(--motion-120)] ${open ? 'rotate-180' : ''}`}
                      />
                      {clause.kind}
                    </span>
                    <span className={clause.enabled ? 'stamp stamp-allowed' : 'stamp stamp-muted'}>
                      {clause.enabled ? 'Armed' : 'Dormant'}
                    </span>
                  </button>
                  <p className="ledger-mono mt-2 text-[var(--color-ink2)]">
                    {clause.id}
                    {clause.param ? ` · ${clause.param}` : ''}
                  </p>

                  <AnimatePresence initial={false}>
                    {open ? (
                      <motion.div
                        key="detail"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
                        className="overflow-hidden"
                      >
                        <div className="mt-4 grid gap-4 border-t border-[var(--color-rule)] pt-4 md:grid-cols-2">
                          <div>
                            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                              Rule
                            </p>
                            <p className="mt-2 text-[14px] leading-relaxed">{ruleText(clause.kind, clause.param)}</p>
                          </div>
                          <div>
                            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                              Predicate
                            </p>
                            <pre className="ledger-mono mt-2 overflow-x-auto border border-[var(--color-rule)] bg-[var(--color-paper)] p-3 text-[12px] leading-relaxed">
                              {predicateSource({ id: clause.id, kind: clause.kind, param: clause.param })}
                            </pre>
                          </div>
                        </div>

                        <div className="mt-5">
                          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                            Receipts
                          </p>
                          {deciding.length === 0 ? (
                            <p className="mt-2 text-[13px] leading-relaxed text-[var(--color-ink2)]">
                              No crossing has been decided by this clause yet.
                            </p>
                          ) : (
                            <ul className="mt-2 space-y-2">
                              {deciding.map((receipt, receiptIndex) => (
                                <li key={`${receipt.id}-${receiptIndex}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                                  <span className="ledger-mono text-[var(--color-ink2)]">
                                    {receipt.height ? <>#<CountUp value={receipt.height} /></> : receipt.id}
                                  </span>
                                  <span className="text-[13px]">{receipt.action || 'crossing'}</span>
                                  <span className="ledger-mono text-[var(--color-ink2)]">{parseLiveNumericAmount(receipt.amount) !== null ? <CountUp value={parseLiveNumericAmount(receipt.amount) ?? 0} /> : 'not available'}</span>
                                  <span className="ledger-mono text-[var(--color-ink2)]">{receipt.recipient}</span>
                                  <motion.span
                                    className={receipt.verdict === 'ALLOWED' ? 'stamp stamp-allowed' : 'stamp stamp-halted'}
                                    initial={{ opacity: 0, scale: 0.94 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                                  >
                                    {receipt.verdict}
                                  </motion.span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
