"use client";

import { useLintel } from './state-provider';

/**
 * The wallet gate for the vault.
 *
 * The execute control stays disabled until a dry-run verdict says ALLOWED.
 * The Adena connection, network switch and confirmation happen inside the
 * shared receipt dialog, so the gate never signs anything itself.
 */
export function WalletGate({
  allowed,
  onExecute,
  pending,
  label,
}: {
  allowed: boolean;
  onExecute?: () => void;
  pending?: boolean;
  label: string;
}) {
  const { state } = useLintel();

  return (
    <div className="flex flex-wrap items-center gap-3">
      {state.wallet.connected ? (
        <span className="stamp stamp-allowed" data-testid="wallet-address">{state.wallet.address}</span>
      ) : null}
      <button
        type="button"
        className="btn"
        onClick={onExecute}
        disabled={!allowed || pending}
        data-testid="vault-execute"
      >
        {pending ? 'Executing…' : label}
      </button>
      <span className="text-[12px] text-[var(--color-ink2)]">
        {allowed
          ? 'Open the receipt to connect, confirm and broadcast.'
          : 'The execute control stays disabled until the dry-run verdict is Allowed.'}
      </span>
    </div>
  );
}
