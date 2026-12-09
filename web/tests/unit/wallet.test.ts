import { describe, expect, it } from 'vitest';
import { accountAddressFromResponse, walletStatusFromAccount } from '@/lib/wallet/adena';

describe('accountAddressFromResponse', () => {
  it('reads the address out of an Adena account response', () => {
    const address = accountAddressFromResponse({
      data: { address: 'g1abc', accountNumber: '1', coins: '', chainId: 'onyx-1', sequence: '2', status: 'ACTIVE', publicKey: null },
    });
    expect(address).toBe('g1abc');
  });

  it('returns an empty string when the response has no address', () => {
    expect(accountAddressFromResponse({})).toBe('');
    expect(accountAddressFromResponse(null)).toBe('');
  });
});

describe('walletStatusFromAccount', () => {
  it('reports a connected wallet with its address', () => {
    expect(walletStatusFromAccount({ data: { address: 'g1xyz' } })).toEqual({
      connected: true,
      address: 'g1xyz',
      error: '',
    });
  });

  it('reports a disconnected wallet without inventing an address', () => {
    expect(walletStatusFromAccount({})).toEqual({ connected: false, address: '', error: '' });
  });
});
