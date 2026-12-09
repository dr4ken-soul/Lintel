"use client";

import { useState } from 'react';
import { dryRunCrossing, type DryRunResult } from '@/lib/onyx/actions';
import { executeCrossing } from '@/lib/wallet/execute';
import { WalletGate } from './wallet-gate';

interface Props {
  treasuryPackage: string;
  policyPackage: string;
}

/**
 * The vault simulator.
 *
 * The operator describes a crossing (action, recipient, amount, memo). The
 * dry-run asks the live realms for their verdict; the execute control stays
 * disabled until that verdict is ALLOWED. Nothing here is simulated locally.
 */
export function VaultSimulator({ treasuryPackage, policyPackage }: Props) {
  const [action, setAction] = useState('AgentPayout');
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('100000ugnot');
  const [memo, setMemo] = useState('');
  const [result, setResult] = useState<DryRunResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [txHash, setTxHash] = useState('');

  const allowed = result?.verdict.verdict === 'ALLOWED';

  async function runDryRun() {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const parsed = Number(amount.trim().replace(/ugnot$/i, ''));
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setError('the amount must be a positive integer in ugnot');
        return;
      }
      if (!recipient.trim()) {
        setError('a crossing needs a recipient');
        return;
      }
      const dry = await dryRunCrossing({
        action: action.trim(),
        recipient: recipient.trim(),
        amount: parsed,
        memo,
      });
      setResult(dry);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function execute() {
    setExecuting(true);
    setError('');
    setTxHash('');
    try {
      const parsed = Number(amount.trim().replace(/ugnot$/i, ''));
      const outcome = await executeCrossing({
        policyPackage,
        action: action.trim(),
        recipient: recipient.trim(),
        amount: parsed,
        memo,
        clauseId: result?.clauseId ?? '',
      });
      if (!outcome.ok) {
        setError(outcome.error);
        return;
      }
      setTxHash(outcome.txHash);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setExecuting(false);
    }
  }

  return (
    <section className="sheet p-6" aria-label="Crossing simulator">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-display text-[24px] tracking-[-0.04em]">Simulate a crossing</h2>
        <span className="ledger-mono text-[var(--color-ink2)]">{policyPackage}</span>
      </div>

      <form
        className="mt-6 grid gap-4 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          void runDryRun();
        }}
      >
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
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Recipient</span>
          <input
            className="field mt-2"
            value={recipient}
            onChange={(event) => setRecipient(event.target.value)}
            name="recipient"
            placeholder="g1…"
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
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Memo</span>
          <input
            className="field mt-2"
            value={memo}
            onChange={(event) => setMemo(event.target.value)}
            name="memo"
            placeholder="why this crossing happens"
          />
        </label>

        <div className="sm:col-span-2">
          <button type="submit" className="btn" disabled={busy} data-testid="vault-dry-run">
            {busy ? 'Dry-running…' : 'Dry-run against the live realms'}
          </button>
        </div>
      </form>

      {error ? (
        <p role="alert" className="mt-5 border-l-2 border-[var(--color-warn)] pl-4 text-[14px] leading-relaxed">
          {error}
        </p>
      ) : null}

      {result ? (
        <div className="mt-6 border-t border-[var(--color-rule)] pt-5" data-testid="vault-verdict">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
              Dry-run verdict
            </p>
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

          <dl className="mt-4 grid gap-4 text-[14px] sm:grid-cols-2">
            <div>
              <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Clause</dt>
              <dd className="ledger-mono mt-1">{result.verdict.clause || '—'}</dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Halt code</dt>
              <dd className="ledger-mono mt-1">{result.verdict.code || '—'}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Reason</dt>
              <dd className="mt-1 leading-relaxed">{result.verdict.reason || '—'}</dd>
            </div>
          </dl>

          {result.verdict.rows.length > 0 ? (
            <ul className="mt-5 space-y-2">
              {result.verdict.rows.map((row, index) => (
                <li key={`${row.clause}-${index}`} className="flex flex-wrap items-baseline gap-3 border-b border-[var(--color-rule)] pb-2">
                  <span className="ledger-mono text-[13px]">{row.clause || 'unfiled'}</span>
                  <span className="ledger-mono text-[12px] text-[var(--color-ink2)]">{row.kind}</span>
                  <span className={row.result === 'ALLOWED' ? 'stamp stamp-allowed' : 'stamp stamp-halted'}>
                    {row.result}
                  </span>
                  {row.reason ? <span className="text-[13px] text-[var(--color-ink2)]">{row.reason}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}

          {result.verdict.operational.length > 0 ? (
            <ul className="mt-4 space-y-2">
              {result.verdict.operational.map((verdict, index) => (
                <li key={`${verdict.clause}-${index}`} className="flex flex-wrap items-baseline gap-3">
                  <span className="ledger-mono text-[13px]">{verdict.clause || 'vault'}</span>
                  <span className="ledger-mono text-[12px] text-[var(--color-ink2)]">{verdict.kind}</span>
                  <span className={verdict.allowed ? 'stamp stamp-allowed' : 'stamp stamp-halted'}>
                    {verdict.allowed ? 'ALLOWED' : 'HALTED'}
                  </span>
                  {verdict.reason ? <span className="text-[13px] text-[var(--color-ink2)]">{verdict.reason}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}

          {result.verdict.error ? (
            <p className="mt-4 text-[13px] leading-relaxed text-[var(--color-ink2)]">{result.verdict.error}</p>
          ) : null}

          {txHash ? (
            <p className="mt-4 text-[13px] leading-relaxed" data-testid="vault-tx-hash">
              Broadcast: <span className="ledger-mono">{txHash}</span>
            </p>
          ) : null}

          <div className="mt-6 border-t border-[var(--color-rule)] pt-5">
            <WalletGate
              allowed={allowed}
              pending={executing}
              label="Execute on-chain"
              onExecute={() => void execute()}
            />
          </div>
        </div>
      ) : null}

      <p className="mt-6 text-[13px] leading-relaxed text-[var(--color-ink2)]">
        The dry-run asks <span className="ledger-mono">{policyPackage}</span> and{' '}
        <span className="ledger-mono">{treasuryPackage}</span> for their verdict. The execute control
        unlocks only when that verdict is Allowed.
      </p>
    </section>
  );
}
