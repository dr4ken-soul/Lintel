import type { Metadata } from 'next';
import { CrossingLedger, CrossingTraceRail, type CrossingTrace } from '@/components/crossing-ledger';
import { RedTeamArena } from '@/components/redteam-arena';
import { StatuteExplorer } from '@/components/statute-explorer';
import { VaultSimulator } from '@/components/vault-simulator';
import { CountUp } from '@/components/count-up';
import { loadDeploymentPlan } from '@/lib/deployment';
import { OnyxRpc } from '@/lib/gno/client';
import { readNodeStatus, readPolicyRealm, readTreasuryTelemetry } from '@/lib/onyx/live';

export const metadata: Metadata = {
  title: 'Vault: the customs crossing ledger',
  description: 'Live view of the Onyx policy realm: active clauses, crossing receipts and realm stats.',
};

export const dynamic = 'force-dynamic';

/**
 * The vault.
 *
 * The treasury side and the policy side are read from two different realms
 * and they are deliberately not averaged into one number: the treasury holds
 * funds and counts deposits and payouts, the policy realm counts the
 * crossings it judged. Every figure below is either read from the node or
 * reported as unreadable.
 */
export default async function VaultPage() {
  const plan = loadDeploymentPlan();
  const rpc = new OnyxRpc({ rpcUrl: plan.rpcUrl, chainId: plan.chainId, timeoutMs: 12_000 });

  // The three reads run in parallel. Each one reports its own failure and
  // none of them blocks the others.
  const policyErrors: string[] = [];
  const [node, policy, treasury] = await Promise.all([
    readNodeStatus(rpc),
    readPolicyRealm(rpc, plan.policyPackage).catch((error: unknown) => {
      policyErrors.push((error as Error).message);
      return null;
    }),
    readTreasuryTelemetry(rpc, plan.treasuryPackage),
  ]);

  const receipts = policy?.receipts ?? [];
  const stats = policy?.stats ?? null;

  // The rail shows how each recorded crossing was judged. Every frame comes
  // from the receipt the policy realm wrote.
  const traces: CrossingTrace[] = receipts.map((receipt, index) => ({
    id: receipt.id || `receipt-${index}`,
    source: 'realm',
    frames: [
      { id: 'crossing', label: 'Crossing', detail: receipt.action || 'unknown action' },
      { id: 'recipient', label: 'Recipient', detail: receipt.recipient || 'not available', mono: true },
      { id: 'amount', label: 'Amount', detail: receipt.amount || 'not available', mono: true },
      { id: 'clause', label: 'Clause', detail: receipt.clause || 'unfiled', mono: true },
    ],
    verdict: receipt.verdict,
    verdictCode: receipt.verdict === 'HALTED' ? receipt.clause : undefined,
    reason: receipt.reason,
    height: receipt.height ?? undefined,
  }));
  const live = node.state === 'live';
  const codeExecutionDisabled = policyErrors.some((message) => /allow_code_execution/i.test(message));

  return (
    <div className="mx-auto max-w-[1400px] px-5 py-12 md:px-8 md:py-16">
      <p className="section-index">THE VAULT</p>

      <div className="mt-8 grid gap-6 md:grid-cols-4">
        {[
          { label: 'Node', value: live ? 'Onyx live' : 'Unreachable' },
          { label: 'Block height', value: node.blockHeight ? <CountUp value={node.blockHeight} /> : 'not available' },
          { label: 'Checks', value: stats?.checks === null || stats?.checks === undefined ? 'not available' : <CountUp value={stats.checks} /> },
          { label: 'Halted', value: stats?.halted === null || stats?.halted === undefined ? 'not available' : <CountUp value={stats.halted} /> },
        ].map((item) => (
          <div key={item.label} className="sheet px-5 py-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
              {item.label}
            </p>
            <p className="font-display mt-1 text-[24px] tracking-[-0.04em]">{item.value}</p>
          </div>
        ))}
      </div>

      {!live ? (
        <p
          role="status"
          className="mt-6 border-l-2 border-[var(--color-warn)] pl-4 text-[14px] leading-relaxed text-[var(--color-ink2)]"
        >
          The Onyx node did not answer: {node.message}. Nothing below is filled in from a previous
          reading.
        </p>
      ) : null}

      {codeExecutionDisabled ? (
        <p
          role="status"
          className="mt-6 border-l-2 border-[var(--color-warn)] pl-4 text-[14px] leading-relaxed text-[var(--color-ink2)]"
        >
          This node runs with <code className="ledger-mono">rpc.allow_code_execution = false</code>, so
          the realm queries that run code are refused. The vault reports that refusal instead of a
          clean ledger.
        </p>
      ) : null}

      {policyErrors.length > 0 ? (
        <ul className="mt-4 space-y-1 text-[13px] leading-relaxed text-[var(--color-ink2)]">
          {policyErrors.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      ) : null}

      <section className="mt-14" aria-labelledby="telemetry-heading">
        <h1 id="telemetry-heading" className="font-display text-[clamp(28px,4vw,44px)] tracking-[-0.05em]">
          Vault telemetry
        </h1>
        <p className="mt-3 max-w-[62ch] text-[15px] leading-relaxed text-[var(--color-ink2)]">
          Two realms, two ledgers. The treasury realm holds the funds; the policy realm judges the
          crossings. Their counters are not the same counter and are never added together.
        </p>

        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <div className="sheet p-6">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
              Treasury realm
            </p>
            <p className="ledger-mono mt-2 text-[13px]">{plan.treasuryPackage}</p>
            <dl className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  Total
                </dt>
                <dd className="ledger-mono mt-1">
                  {treasury.totalUgnot === null ? 'not available' : `${treasury.totalUgnot}ugnot`}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  Available
                </dt>
                <dd className="ledger-mono mt-1">{treasury.availableUgnot === '' ? 'not available' : treasury.availableUgnot}</dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  Reserve
                </dt>
                <dd className="ledger-mono mt-1">{treasury.reserveUgnot === '' ? 'not available' : treasury.reserveUgnot}</dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  Deposits
                </dt>
                <dd className="ledger-mono mt-1">
                  {treasury.deposits === null ? 'not available' : String(treasury.deposits)}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  Payouts
                </dt>
                <dd className="ledger-mono mt-1">
                  {treasury.payouts === null ? 'not available' : String(treasury.payouts)}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  Max outflow
                </dt>
                <dd className="ledger-mono mt-1">{treasury.maxSingleOutflow === '' ? 'not available' : treasury.maxSingleOutflow}</dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  Reserve floor
                </dt>
                <dd className="ledger-mono mt-1">{treasury.reserveFloor === '' ? 'not available' : treasury.reserveFloor}</dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  Allowed callers
                </dt>
                <dd className="ledger-mono mt-1">
                  {treasury.allowedCallers.length > 0 ? treasury.allowedCallers.join(', ') : 'not available'}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  Blocked functions
                </dt>
                <dd className="ledger-mono mt-1">
                  {treasury.blockedFunctions.length > 0 ? treasury.blockedFunctions.join(', ') : 'not available'}
                </dd>
              </div>
            </dl>
            {treasury.error ? (
              <p className="mt-4 text-[13px] leading-relaxed text-[var(--color-ink2)]">{treasury.error}</p>
            ) : null}
          </div>

          <div className="sheet p-6">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
              Policy realm
            </p>
            <p className="ledger-mono mt-2 text-[13px]">{plan.policyPackage}</p>
            <dl className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  Checks
                </dt>
                <dd className="ledger-mono mt-1">{stats?.checks === null || stats?.checks === undefined ? 'not available' : <CountUp value={stats.checks} />}</dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  Allowed
                </dt>
                <dd className="ledger-mono mt-1">{stats?.allowed === null || stats?.allowed === undefined ? 'not available' : <CountUp value={stats.allowed} />}</dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  Halted
                </dt>
                <dd className="ledger-mono mt-1">{stats?.halted === null || stats?.halted === undefined ? 'not available' : <CountUp value={stats.halted} />}</dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  Window
                </dt>
                <dd className="ledger-mono mt-1">
                  {stats?.windowSeconds === null || stats?.windowSeconds === undefined ? 'not available' : `${stats.windowSeconds}s`}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  Breaker
                </dt>
                <dd className="ledger-mono mt-1">{stats?.breakerTripped === null || stats?.breakerTripped === undefined ? 'not available' : stats.breakerTripped ? 'tripped' : 'closed'}</dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  Active clauses
                </dt>
                <dd className="ledger-mono mt-1">
                  {policy ? <CountUp value={policy.statutes.filter((clause) => clause.enabled).length} /> : 'not available'}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      <section className="mt-16">
        <VaultSimulator policyPackage={plan.policyPackage} treasuryPackage={plan.treasuryPackage} />
      </section>

      <section className="mt-16" aria-labelledby="ledger-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <h2 id="ledger-heading" className="font-display text-[clamp(28px,4vw,44px)] tracking-[-0.05em]">
            Customs Crossing Ledger
          </h2>
          <p className="ledger-mono text-[var(--color-ink2)]">{plan.policyPackage}</p>
        </div>
        <p className="mt-3 max-w-[62ch] text-[15px] leading-relaxed text-[var(--color-ink2)]">
          Every crossing the policy realm judged, in the order it was recorded. A halt is stamped at
          the end of the line, never hidden in a column.
        </p>
        <h2 className="mt-6 font-display text-[22px] tracking-[-0.035em]">Recent operations</h2>

        <div className="mt-4 grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <CrossingLedger
            receipts={receipts}
            emptyMessage={
              codeExecutionDisabled
                ? 'This node refuses realm code execution, so no receipts could be read.'
                : policyErrors.length > 0
                  ? `The ledger could not be read: ${policyErrors.join(' · ')}`
                  : 'No crossing has been recorded yet.'
            }
          />
          <CrossingTraceRail
            traces={traces}
            title="Crossing trace"
            emptyMessage={
              codeExecutionDisabled
                ? 'This node refuses realm code execution, so no crossing could be traced.'
                : policyErrors.length > 0
                  ? `The crossings could not be read: ${policyErrors.join(' · ')}`
                  : 'No crossing has been traced yet.'
            }
          />
        </div>
      </section>

      <section className="mt-16">
        <StatuteExplorer label="Reference clauses" />
      </section>

      <section className="mt-16">
        <RedTeamArena
          kinds={Array.from(
            new Set(
              (policy?.statutes ?? []).map((clause) => clause.kind).filter((kind) => kind.length > 0),
            ),
          ).length > 0
            ? Array.from(
                new Set(
                  (policy?.statutes ?? []).map((clause) => clause.kind).filter((kind) => kind.length > 0),
                ),
              )
            : ['MaxSingleOutflow', 'RecipientAllowlist', 'WindowCap']}
        />
      </section>
    </div>
  );
}
