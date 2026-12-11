import { describe, expect, it } from 'vitest';
import { initialState, stateReducer, type LintelState } from '@/lib/state/store';

describe('stateReducer', () => {
  it('opens and closes the dialog', () => {
    const opened = stateReducer(initialState, { type: 'dialog/open', payload: { title: 'Statute sheet' } });
    expect(opened.dialog.open).toBe(true);
    expect(opened.dialog.title).toBe('Statute sheet');

    const closed = stateReducer(opened, { type: 'dialog/close' });
    expect(closed.dialog.open).toBe(false);
    expect(closed.dialog.title).toBe('');
  });

  it('records the selected statute', () => {
    const next = stateReducer(initialState, { type: 'statute/select', payload: 'single-outflow-cap' });
    expect(next.selectedStatuteId).toBe('single-outflow-cap');
  });

  it('leaves the height undefined before the first live reading', () => {
    expect(initialState.network.blockHeight).toBeUndefined();
    const failed = stateReducer(initialState, {
      type: 'network/status',
      payload: { state: 'offline', blockHeight: undefined, chainId: '' },
    });
    expect(failed.network.blockHeight).toBeUndefined();
    expect(failed.network.state).toBe('offline');
  });

  it('keeps a last good height while the node is stale offline', () => {
    const live = stateReducer(initialState, {
      type: 'network/status',
      payload: { state: 'live', blockHeight: 120, chainId: 'onyx-1' },
    });
    const failed = stateReducer(live, {
      type: 'network/status',
      payload: { state: 'offline', blockHeight: undefined, chainId: '' },
    });
    expect(failed.network.state).toBe('offline');
    expect(failed.network.blockHeight).toBe(120);
  });

  it('marks repeated offline readings stale until a new live reading', () => {
    const live = stateReducer(initialState, {
      type: 'network/status',
      payload: { state: 'live', blockHeight: 120, chainId: 'onyx-1' },
    });
    const offline = stateReducer(live, {
      type: 'network/status',
      payload: { state: 'offline', blockHeight: undefined, chainId: '' },
    });
    expect(offline.network.stale).toBe(true);
    const repeated = stateReducer(offline, {
      type: 'network/status',
      payload: { state: 'offline', blockHeight: undefined, chainId: '' },
    });
    expect(repeated.network.stale).toBe(true);
    const recovered = stateReducer(repeated, {
      type: 'network/status',
      payload: { state: 'live', blockHeight: 121, chainId: 'onyx-1' },
    });
    expect(recovered.network.stale).toBe(false);
    expect(recovered.network.blockHeight).toBe(121);
  });

  it('records the wallet connection state', () => {
    const connected = stateReducer(initialState, {
      type: 'wallet/status',
      payload: { connected: true, address: 'g1abc', error: '' },
    });
    expect(connected.wallet).toEqual({ connected: true, address: 'g1abc', error: '' });
  });

  it('does not mutate the previous state', () => {
    const before: LintelState = initialState;
    const after = stateReducer(before, { type: 'statute/select', payload: 'x' });
    expect(before.selectedStatuteId).toBe('');
    expect(after).not.toBe(before);
  });
});
