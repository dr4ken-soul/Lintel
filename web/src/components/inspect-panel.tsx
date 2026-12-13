'use client';

import { useState } from 'react';
import { dryRunCrossing } from '@/lib/onyx/actions';

export interface InspectPanelProps {
  policyPackage: string;
  treasuryPackage: string;
  codeExecutionDisabled: boolean;
  statuteIds: string[];
}

/**
 * The crossing simulator.
 *
 * It asks the live realms for their verdict through the server, so the audit
 * rows shown here are the rows the node returned. When the node refuses the
 * query the panel says so plainly instead of showing a verdict.
 */
export function InspectPanel({
  policyPackage,
  treasuryPackage,
  codeExecutionDisabled,
}: InspectPanelProps) {
  const [agentAddr, setAgentAddr] = useState('');
  const [action, setAction] = useState('AgentPayout');
  const [recipient, setRecipient] = useState(treasuryPackage);
  const [amount, setAmount] = useState('100000ugnot');
  const [result, setResult] = useState<Awaited<ReturnType<typeof dryRunCrossing>> | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function runSimulation() {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const parsed = Number(amount.trim().replace(/ugnot$/i, ''));
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setError('the amount must be a positive integer in ugnot');
        return;
      }
      setResult(
        await dryRunCrossing({
          agentAddr: agentAddr.trim(),
          action: action.trim(),
          recipient: recipient.trim(),
          amount: parsed,
          memo: '',
        }),
      );
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sheet p-6" aria-label="Crossing simulator">
      <h2 className="font-display text-[24px] tracking-[-0.04em]">Simulate a crossing</h2>
      <p className="mt-2 text-[14px] leading-relaxed text-[var(--color-ink2)]">
        The simulation runs against <span className="ledger-mono">{policyPackage}</span>.
      </p>

      <form
        className="mt-6 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void runSimulation();
        }}
      >
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Agent address</span>
          <input
            className="field mt-2"
            value={agentAddr}
            onChange={(event) => setAgentAddr(event.target.value)}
            name="agentAddr"
            placeholder="g1…"
            required
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Action</span>
            <input
              className="field mt-2"
              value={action}
              onChange={(event) => setAction(event.target.value)}
              name="action"
              required
            />
          </label>
          <label className="block">
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Amount</span>
            <input
              className="field mt-2"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              name="amount"
              required
            />
          </label>
        </div>

        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Recipient</span>
          <input
            className="field mt-2"
            value={recipient}
            onChange={(event) => setRecipient(event.target.value)}
            name="recipient"
            required
          />
        </label>

        <button type="submit" className="btn w-full" disabled={busy || codeExecutionDisabled}>
          {busy ? 'Simulating…' : 'Run simulation'}
        </button>

        {codeExecutionDisabled ? (
          <p className="text-[13px] leading-relaxed text-[var(--color-ink2)]">
            This node refuses realm code execution over RPC, so the simulation cannot run here.
          </p>
        ) : null}
      </form>

      {error ? (
        <p role="alert" className="mt-5 border-l-2 border-[var(--color-warn)] pl-4 text-[14px] leading-relaxed">
          {error}
        </p>
      ) : null}

      {result ? (
        <div className="mt-6 border-t border-[var(--color-rule)] pt-5" data-testid="inspect-result">
          <div className="flex items-center justify-between gap-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Audit row</p>
            <span
              className={
                result.verdict.verdict === 'ALLOWED'
                  ? 'stamp stamp-allowed'
                  : result.verdict.verdict === 'HALTED'
                    ? 'stamp stamp-halted'
                    : 'stamp stamp-muted'
              }
            >
              {result.verdict.verdict}
            </span>
          </div>
          <dl className="mt-4 space-y-3 text-[14px]">
            <div>
              <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Clause</dt>
              <dd className="ledger-mono mt-1">{result.verdict.clause || 'unknown'}</dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Code</dt>
              <dd className="ledger-mono mt-1">{result.verdict.code || 'not available'}</dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Reason</dt>
              <dd className="mt-1 leading-relaxed">{result.verdict.reason || 'not available'}</dd>
            </div>
          </dl>

          {result.verdict.rows.length > 0 ? (
            <ul className="mt-4 space-y-2">
              {result.verdict.rows.map((row, index) => (
                <li key={`${row.clause}-${index}`} className="flex flex-wrap items-baseline gap-3">
                  <span className="ledger-mono text-[13px]">{row.clause || 'unfiled'}</span>
                  <span className={row.result === 'ALLOWED' ? 'stamp stamp-allowed' : 'stamp stamp-halted'}>
                    {row.result}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}

          {result.verdict.error ? (
            <p className="mt-4 text-[13px] leading-relaxed text-[var(--color-ink2)]">{result.verdict.error}</p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
