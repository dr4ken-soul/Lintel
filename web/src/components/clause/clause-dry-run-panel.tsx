'use client';

export interface AuditRow {
  clause: string;
  verdict: 'ALLOWED' | 'HALTED';
  code: string;
  reason: string;
}

export function ClauseDryRunPanel({
  agentAddr,
  action,
  recipient,
  unlistedRecipient,
  amount,
  statuteId,
  effectiveClauseId,
  knownClauseIds,
  busy,
  error,
  audit,
  onAgentAddr,
  onAction,
  onRecipient,
  onUnlistedRecipient,
  onAmount,
  onStatuteId,
  onRun,
}: {
  agentAddr: string;
  action: string;
  recipient: string;
  unlistedRecipient: string;
  amount: string;
  statuteId: string;
  effectiveClauseId: string;
  knownClauseIds: string[];
  busy: boolean;
  error: string;
  audit: AuditRow | null;
  onAgentAddr: (value: string) => void;
  onAction: (value: string) => void;
  onRecipient: (value: string) => void;
  onUnlistedRecipient: (value: string) => void;
  onAmount: (value: string) => void;
  onStatuteId: (value: string) => void;
  onRun: () => void;
}) {
  return (
    <div className="mt-7">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Dry-run a crossing</p>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Agent address</span>
          <input className="field mt-2" name="agentAddr" value={agentAddr} placeholder="g1…" onChange={(event) => onAgentAddr(event.target.value)} required />
        </label>
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Action</span>
          <input className="field mt-2" name="action" value={action} onChange={(event) => onAction(event.target.value)} />
        </label>
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Amount</span>
          <input className="field mt-2" name="amount" value={amount} onChange={(event) => onAmount(event.target.value)} />
        </label>
      </div>
      <label className="mt-4 block">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Recipient</span>
        <input className="field mt-2" name="recipient" value={recipient} placeholder="gno.land/r/deployer/treasury" onChange={(event) => onRecipient(event.target.value)} />
      </label>
      <label className="mt-4 block">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Unlisted recipient</span>
        <input className="field mt-2" name="unlistedRecipient" value={unlistedRecipient} placeholder="real live g1 address" onChange={(event) => onUnlistedRecipient(event.target.value)} />
        <p className="mt-2 text-[12px] leading-relaxed text-[var(--color-ink2)]">Leave empty when no real unlisted address exists. The unlisted vector stays unknown and registration stays disabled.</p>
      </label>
      <label className="mt-4 block">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Clause under test</span>
        <input className="field mt-2" name="statuteId" value={statuteId} placeholder={effectiveClauseId || knownClauseIds[0] || 'single-outflow-cap'} onChange={(event) => onStatuteId(event.target.value)} />
      </label>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" className="btn" onClick={onRun} disabled={busy}>{busy ? 'Running…' : 'Dry-run against the realm'}</button>
        <span className="ledger-mono text-[var(--color-ink2)]">POST /api/inspect</span>
      </div>
      {error ? (
        <div role="alert" className="mt-5 border-l-2 border-[var(--color-halt)] pl-4">
          <p className="text-[14px] leading-relaxed">{error}</p>
          <button type="button" className="btn btn-ghost mt-3 min-h-[36px] px-4" onClick={onRun}>Retry</button>
        </div>
      ) : null}
      {audit ? (
        <div className="mt-5 border border-[var(--color-rule)] p-4" data-testid="audit-row">
          <div className="flex items-center justify-between gap-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Audit row</p>
            <span className={audit.verdict === 'ALLOWED' ? 'stamp stamp-allowed' : 'stamp stamp-halted'}>{audit.verdict}</span>
          </div>
          <dl className="mt-3 space-y-2 text-[14px]">
            <div><dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Clause</dt><dd className="ledger-mono mt-1">{audit.clause || 'unknown'}</dd></div>
            {audit.code ? <div><dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Code</dt><dd className="ledger-mono mt-1 text-[var(--color-halt)]">{audit.code}</dd></div> : null}
            {audit.reason ? <div><dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Reason</dt><dd className="mt-1 leading-relaxed">{audit.reason}</dd></div> : null}
          </dl>
        </div>
      ) : null}
    </div>
  );
}
