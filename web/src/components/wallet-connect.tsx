'use client';

import { useState } from 'react';
import { useLintel } from './state-provider';
import { accountAddressFromResponse, hasAdenaExtension } from '@/lib/wallet/adena';
import { AlertTriangle, Check, Spinner, Wallet } from './icons';

/**
 * Adena wallet connect button.
 *
 * The extension is optional: when it is not installed the button explains
 * that instead of throwing, and the app keeps working read-only.
 */
export function WalletConnect() {
  const { state, dispatch } = useLintel();
  const [busy, setBusy] = useState(false);

  async function connect() {
    setBusy(true);
    try {
      if (!hasAdenaExtension()) {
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
      const address = accountAddressFromResponse(account as never);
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
      <span className="stamp stamp-allowed" data-testid="wallet-address">
        <Check className="h-3.5 w-3.5" />
        {state.wallet.address}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className="btn btn-ghost min-h-[40px] px-4" onClick={() => void connect()} disabled={busy}>
        {busy ? <Spinner className="h-4 w-4 animate-spin" /> : <Wallet className="h-4 w-4" />}
        {busy ? 'Connecting…' : 'Connect wallet'}
      </button>
      {state.wallet.error ? (
        <span role="status" className="flex items-center gap-1.5 text-[12px] text-[var(--color-halt)]">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {state.wallet.error}
        </span>
      ) : null}
    </span>
  );
}
