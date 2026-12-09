'use client';

import { useLintel } from './state-provider';

/**
 * Live Onyx reachability badge.
 *
 * It reads the shared network state, which the provider fills from the app's
 * own /api/health route (that query runs server-side, so the browser never
 * makes a cross-origin RPC call). The badge never pretends the chain is
 * reachable.
 */
export function NetworkBadge() {
  const { state } = useLintel();
  const { state: networkState, blockHeight } = state.network;

  const label = networkState === 'live' ? 'Onyx live' : networkState === 'offline' ? 'Onyx unreachable' : 'Onyx';
  const className =
    networkState === 'live' ? 'stamp stamp-live' : networkState === 'offline' ? 'stamp stamp-halted' : 'stamp stamp-muted';

  return (
    <span className={className} data-testid="network-badge" data-network-state={networkState}>
      <span aria-hidden="true" className="inline-block h-[6px] w-[6px] bg-current" />
      {label}
      {networkState === 'live' && blockHeight ? (
        <span className="font-mono normal-case tracking-normal">#{blockHeight}</span>
      ) : null}
    </span>
  );
}
