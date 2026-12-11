'use client';

export function ClauseRegisterPanel({
  preview,
  onRegister,
  canRegister,
  evaluationStatus,
}: {
  preview: string;
  onRegister: () => void;
  canRegister: boolean;
  evaluationStatus: string;
}) {
  return (
    <div className="mt-8 border-t border-[var(--color-rule)] pt-6">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Register on chain</p>
      <p className="ledger-mono mt-3">{preview || 'not available'}</p>
      <p className="mt-2 text-[13px] leading-relaxed text-[var(--color-ink2)]">
        Registration is a signed realm call from your wallet. Nothing is broadcast until the wallet signs it.
      </p>
      <p className="ledger-mono mt-2 text-[12px] text-[var(--color-ink2)]">{evaluationStatus}</p>
      <button type="button" className="btn mt-4" onClick={onRegister} disabled={!canRegister}>Register on-chain</button>
    </div>
  );
}
