'use client';

import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ClauseComposer } from './clause-composer';
import { CrossingTraceRail, type CrossingTrace } from './crossing-ledger';
import { LivingStatuteLedger } from './statute-explorer';
import type { CrossingReceipt, RealmStats, StatuteClause } from '@/lib/gno/queries';
import { CountUp } from './count-up';

export interface LivingStatuteHomeProps {
  clauses: StatuteClause[];
  receipts: CrossingReceipt[];
  stats: RealmStats | null;
  error: string;
  codeExecutionDisabled: boolean;
  nodeState: 'live' | 'offline';
  policyPackage: string;
  treasuryPackage: string;
  children?: ReactNode;
}

/**
 * The home screen of the Living Statute Sheet: the live ledger on the left,
 * the composer underneath it, and the crossing trace rail pinned to the
 * right. The realm data comes from the server render; a Retry re-reads it.
 */
export function LivingStatuteHome({
  clauses,
  receipts,
  stats,
  error,
  codeExecutionDisabled,
  nodeState,
  policyPackage,
  treasuryPackage,
  children,
}: LivingStatuteHomeProps) {
  const router = useRouter();
  const [composerOpen, setComposerOpen] = useState(false);
  const [simulated, setSimulated] = useState<CrossingTrace[]>([]);

  const retry = useCallback(() => {
    router.refresh();
  }, [router]);

  const recordedTraces = useMemo<CrossingTrace[]>(
    () =>
      receipts.map((receipt, index) => ({
        id: `receipt-${receipt.id}-${index}`,
        source: 'realm' as const,
        frames: [
          { id: 'crossing', label: 'Crossing', detail: receipt.action || 'crossing' },
          { id: 'recipient', label: 'Recipient', detail: receipt.recipient || 'not recorded', mono: true },
          { id: 'amount', label: 'Amount', detail: receipt.amount || 'not recorded', mono: true },
          { id: 'clause', label: 'Decided by', detail: receipt.clause || 'not recorded', mono: true },
        ],
        verdict: receipt.verdict === 'ALLOWED' ? ('ALLOWED' as const) : ('HALTED' as const),
        reason: receipt.reason,
        height: receipt.height,
      })),
    [receipts],
  );

  const traces = useMemo(() => [...simulated, ...recordedTraces], [simulated, recordedTraces]);

  const pushTrace = useCallback((trace: CrossingTrace) => {
    setSimulated((current) => [trace, ...current].slice(0, 12));
  }, []);

  return (
    <div className="mx-auto max-w-[1400px] px-5 py-6 md:px-8 md:py-8">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="min-w-0">
          {children}

          <LivingStatuteLedger
            clauses={clauses}
            receipts={receipts}
            error={error}
            codeExecutionDisabled={codeExecutionDisabled}
            onRetry={retry}
            onDraftClause={() => setComposerOpen(true)}
          />

          <div className="mt-8 flex flex-wrap items-center gap-6">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setComposerOpen((open) => !open)}
              aria-expanded={composerOpen}
              aria-controls="clause-composer"
            >
              {composerOpen ? 'Close the composer' : 'Open the composer'}
            </button>
            <p className="ledger-mono text-[var(--color-ink2)]">
              {stats
                ? <>{stats.checks === null || stats.checks === undefined ? 'not available' : <CountUp value={stats.checks} />} checks · {stats.allowed === null || stats.allowed === undefined ? 'not available' : <CountUp value={stats.allowed} />} allowed · {stats.halted === null || stats.halted === undefined ? 'not available' : <CountUp value={stats.halted} />} halted</>
                : 'Realm counters unavailable'}
            </p>
            {stats?.breakerTripped ? <span className="stamp stamp-halted">Circuit breaker tripped</span> : null}
          </div>

          <div id="clause-composer" className="mt-6">
            {composerOpen ? (
              <ClauseComposer
                policyPackage={policyPackage}
                treasuryPackage={treasuryPackage}
                knownClauseIds={clauses.map((clause) => clause.id)}
                onTrace={pushTrace}
              />
            ) : null}
          </div>
        </div>

        <div className="lg:sticky lg:top-[72px]">
          <CrossingTraceRail
            traces={traces}
            emptyMessage={
              error
                ? codeExecutionDisabled
                  ? 'This node refuses realm code execution over RPC, so no crossing could be traced.'
                  : `The realm could not be read: ${error}`
                : 'No crossing has been traced yet. Run a dry-run in the composer to trace one.'
            }
          />
          <p className="ledger-mono mt-4 text-[var(--color-ink2)]">
            {nodeState === 'live' ? 'Onyx reachable' : 'Onyx unreachable'} · {policyPackage}
          </p>
        </div>
      </div>
    </div>
  );
}
