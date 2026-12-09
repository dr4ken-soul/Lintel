import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Dialog } from '@/components/dialog';
import { initialState, stateReducer, type LintelState } from '@/lib/state/store';
import type { ReceiptAction } from '@/lib/wallet/receipt';

const action: ReceiptAction = {
  kind: 'call',
  network: 'onyx-1',
  rpcUrl: 'https://rpc.onyx.testnets.gno.land:443',
  gnowebUrl: 'https://onyx.testnets.gno.land',
  pkgPath: 'gno.land/r/deployer/lintel',
  func: 'RegisterClause',
  args: ['cap', 'MaxSingleOutflow'],
  gasFee: '4000ugnot',
  gasWanted: 4_000_000,
  deposit: '0ugnot',
};

describe('receipt state', () => {
  it('opens a receipt with the action metadata and the Adena tab', () => {
    const next = stateReducer(initialState, { type: 'receipt/open', payload: { action } });
    expect(next.receipt.open).toBe(true);
    expect(next.receipt.tab).toBe('adena');
    expect(next.receipt.action?.pkgPath).toBe('gno.land/r/deployer/lintel');
    expect(next.receipt.hash).toBe('');
  });

  it('switches tabs and records the transaction lifecycle', () => {
    let state: LintelState = stateReducer(initialState, { type: 'receipt/open', payload: { action } });
    state = stateReducer(state, { type: 'receipt/tab', payload: 'gnomcp' });
    expect(state.receipt.tab).toBe('gnomcp');

    state = stateReducer(state, { type: 'receipt/status', payload: { status: 'confirming', address: 'g1abc' } });
    expect(state.receipt.status).toBe('confirming');
    expect(state.receipt.address).toBe('g1abc');

    state = stateReducer(state, { type: 'receipt/status', payload: { status: 'confirmed', hash: 'real-hash', height: 42 } });
    expect(state.receipt.hash).toBe('real-hash');
    expect(state.receipt.height).toBe(42);
  });

  it('closes and clears the receipt without touching the wallet state', () => {
    const connected: LintelState = {
      ...initialState,
      wallet: { connected: true, address: 'g1abc', error: '' },
    };
    let state = stateReducer(connected, { type: 'receipt/open', payload: { action } });
    state = stateReducer(state, { type: 'receipt/status', payload: { status: 'confirmed', hash: 'h' } });
    state = stateReducer(state, { type: 'receipt/close' });
    expect(state.receipt.open).toBe(false);
    expect(state.receipt.hash).toBe('');
    expect(state.receipt.action).toBe(null);
    expect(state.wallet.address).toBe('g1abc');
  });
});

describe('Dialog', () => {
  it('renders a native dialog element', () => {
    const html = renderToStaticMarkup(
      <Dialog open title="Transaction receipt" description="Call RegisterClause" onClose={() => {}}>
        <p>body</p>
      </Dialog>,
    );
    expect(html).toContain('<dialog');
    expect(html).toContain('aria-label="Transaction receipt"');
    expect(html).toContain('Call RegisterClause');
  });
});
