"use client";

import { useState } from 'react';
import { useLintel } from './state-provider';

/**
 * The wallet gate for the vault.
 *
 * The execute control stays disabled until a dry-run verdict says ALLOWED.
 * The connect button explains a missing extension instead of failing
 * silently, and the address the wallet reports is the only address shown.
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
  const { state, dispatch } = useLintel();
  const [busy, setBusy] = useState(false);

  async function connect() {
    setBusy(true);
    try {
      if (!('adena' in window)) {
        dispatch({
          type: 'wallet/status',
          payload: { connected: false, address: '', error: 'the Adena extension is not installed in this browser' },
        });
        return;
      }
      const { AdenaSDK } = await import('@adena-wallet/sdk');
      const sdk = AdenaSDK.createAdenaWallet({ isSession: false });
      await sdk.connectWallet();
      const account = (await sdk.getAccount()) as { data?: { address?: string } };
      const address = account?.data?.address ?? '';
      dispatch({
        type: 'wallet/status',
        payload: address
          ? { connected: true, address, error: '' }
          : { connected: false, address: '', error: 'the wallet did not return an account' },
      });
    } catch (error) {
      dispatch({
        type: 'wallet/status',
        payload: { connected: false, address: '', error: (error as Error).message },
      });
    } finally {
      setBusy(false);
    }
  }

  if (state.wallet.connected) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <span className="stamp stamp-allowed" data-testid="wallet-address">
          {state.wallet.address}
        </span>
        <button
          type="button"
          className="btn"
          onClick={onExecute}
          disabled={!allowed || pending}
          data-testid="vault-execute"
        >
          {pending ? 'Executing…' : label}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="btn btn-ghost min-h-[40px] px-4" onClick={() => void connect()} disabled={busy}>
        {busy ? 'Connecting…' : 'Connect wallet'}
      </button>
      <button
        type="button"
        className="btn"
        onClick={onExecute}
        disabled={!allowed || pending}
        data-testid="vault-execute"
      >
        {pending ? 'Executing…' : label}
      </button>
      {state.wallet.error ? (
        <span role="status" className="text-[12px] text-[var(--color-ink2)]">
          {state.wallet.error}
        </span>
      ) : (
        <span className="text-[12px] text-[var(--color-ink2)]">
          {allowed
            ? 'Connect the wallet to execute this crossing.'
            : 'The execute control stays disabled until the dry-run verdict is Allowed.'}
        </span>
      )}
    </div>
  );
}
