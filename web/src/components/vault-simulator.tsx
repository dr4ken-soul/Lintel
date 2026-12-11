"use client";

import { useState } from 'react';
import { dryRunCrossing, type DryRunResult } from '@/lib/onyx/actions';
import { useLintel } from './state-provider';
import { WalletGate } from './wallet-gate';
import { VaultVerdict } from './vault/vault-verdict';
import { ONYX_GNOWEB_URL, ONYX_RPC_URL } from '@/lib/wallet/receipt';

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
  const { openReceipt } = useLintel();
  const [agentAddr, setAgentAddr] = useState('');
  const [action, setAction] = useState('AgentPayout');
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('100000ugnot');
  const [memo, setMemo] = useState('');
  const [result, setResult] = useState<DryRunResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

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
      if (!agentAddr.trim()) {
        setError('a crossing needs the agent address');
        return;
      }
      if (!recipient.trim()) {
        setError('a crossing needs a recipient');
        return;
      }
      const dry = await dryRunCrossing({
        agentAddr: agentAddr.trim(),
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

  function execute() {
    if (!result) return;
    const parsed = Number(amount.trim().replace(/ugnot$/i, ''));
    openReceipt({
      kind: 'call',
      network: 'onyx-1',
      rpcUrl: ONYX_RPC_URL,
      gnowebUrl: ONYX_GNOWEB_URL,
      pkgPath: treasuryPackage,
      func: 'AgentPayout',
      args: [agentAddr.trim(), recipient.trim(), String(parsed)],
      gasFee: '4000ugnot',
      gasWanted: 4_000_000,
      deposit: '0ugnot',
    });
  }

  return (
    <section className="sheet p-6" aria-label="Crossing simulator">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-display text-[24px] tracking-[-0.04em]">Simulate a crossing</h2>
        <span className="ledger-mono text-[var(--color-ink2)]">{policyPackage}</span>
      </div>

      <form className="mt-6 grid gap-4 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); void runDryRun(); }}>
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Agent address</span>
          <input className="field mt-2" value={agentAddr} onChange={(event) => setAgentAddr(event.target.value)} name="agentAddr" placeholder="g1…" required />
        </label>
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Action</span>
          <input className="field mt-2" value={action} onChange={(event) => setAction(event.target.value)} name="action" required />
        </label>
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Recipient</span>
          <input className="field mt-2" value={recipient} onChange={(event) => setRecipient(event.target.value)} name="recipient" placeholder="g1…" required />
        </label>
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Amount</span>
          <input className="field mt-2" value={amount} onChange={(event) => setAmount(event.target.value)} name="amount" required />
        </label>
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Memo</span>
          <input className="field mt-2" value={memo} onChange={(event) => setMemo(event.target.value)} name="memo" placeholder="why this crossing happens" />
        </label>
        <div className="sm:col-span-2">
          <button type="submit" className="btn" disabled={busy} data-testid="vault-dry-run">{busy ? 'Dry-running…' : 'Dry-run against the live realms'}</button>
        </div>
      </form>

      {error ? <p role="alert" className="mt-5 border-l-2 border-[var(--color-warn)] pl-4 text-[14px] leading-relaxed">{error}</p> : null}

      {result ? (
        <>
          <VaultVerdict result={result} />
          <div className="mt-6 border-t border-[var(--color-rule)] pt-5">
            <WalletGate allowed={allowed} label="Execute on-chain" onExecute={execute} />
          </div>
        </>
      ) : null}

      <p className="mt-6 text-[13px] leading-relaxed text-[var(--color-ink2)]">
        The dry-run asks <span className="ledger-mono">{policyPackage}</span> and{' '}
        <span className="ledger-mono">{treasuryPackage}</span> for their verdict. The execute control
        unlocks only when that verdict is Allowed.
      </p>
    </section>
  );
}
