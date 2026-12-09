import { describe, expect, it, vi } from 'vitest';
import {
  buildGnokeyCommand,
  buildGnomcpInvocation,
  parseHaltReason,
  pollTransaction,
  type ReceiptAction,
} from '@/lib/wallet/receipt';

const action: ReceiptAction = {
  kind: 'call',
  network: 'onyx-1',
  rpcUrl: 'https://rpc.onyx.testnets.gno.land:443',
  gnowebUrl: 'https://onyx.testnets.gno.land',
  pkgPath: 'gno.land/r/deployer/lintel',
  func: 'RegisterClause',
  args: ['cap', 'MaxSingleOutflow', '1000000ugnot'],
  gasFee: '4000ugnot',
  gasWanted: 4_000_000,
  deposit: '0ugnot',
};

describe('receipt command builders', () => {
  it('builds the exact gnokey call command for onyx-1', () => {
    const command = buildGnokeyCommand(action, 'lintel');
    expect(command).toContain('gnokey maketx call');
    expect(command).toContain('-pkgpath "gno.land/r/deployer/lintel"');
    expect(command).toContain('-func "RegisterClause"');
    expect(command).toContain('-args "cap" -args "MaxSingleOutflow" -args "1000000ugnot"');
    expect(command).toContain('-gas-fee 4000ugnot -gas-wanted 4000000');
    expect(command).toContain('-chainid onyx-1');
    expect(command).toContain('-remote https://rpc.onyx.testnets.gno.land:443');
    expect(command.endsWith('lintel')).toBe(true);
  });

  it('builds the gnokey run command', () => {
    const command = buildGnokeyCommand({ ...action, kind: 'run' }, 'lintel');
    expect(command).toContain('gnokey maketx run');
  });

  it('builds an exact MCP tools/call JSON payload', () => {
    const invocation = buildGnomcpInvocation(action);
    expect(JSON.parse(invocation)).toEqual({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'gno_call',
        arguments: {
          profile: 'onyx-1',
          realm: 'gno.land/r/deployer/lintel',
          func: 'RegisterClause',
          args: ['cap', 'MaxSingleOutflow', '1000000ugnot'],
        },
      },
    });
  });

  it('uses gno_run for a run action', () => {
    expect(JSON.parse(buildGnomcpInvocation({ ...action, kind: 'run' })).params.name).toBe('gno_run');
  });
});

describe('halt parsing', () => {
  it('extracts the canonical LINTEL_HALT reason', () => {
    expect(parseHaltReason('panic: LINTEL_HALT:cap:MAX_SINGLE_OUTFLOW:crossing exceeds cap')).toBe(
      'LINTEL_HALT:cap:MAX_SINGLE_OUTFLOW:crossing exceeds cap',
    );
  });

  it('returns an empty string when there is no canonical halt', () => {
    expect(parseHaltReason('out of gas')).toBe('');
  });
});

describe('pollTransaction', () => {
  it('polls every two seconds and confirms with the real hash and height', async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response(JSON.stringify({ result: { hash: 'abc', height: '42' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    const result = await pollTransaction('abc', {
      rpcUrl: action.rpcUrl,
      fetchImpl,
      sleep: async () => undefined,
    });
    expect(result).toEqual({
      status: 'confirmed',
      hash: 'abc',
      height: 42,
      reason: '',
      gnowebUrl: 'https://onyx.testnets.gno.land/$search?q=tx%3Aabc',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('reports a halted transaction with its reason', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      result: {
        hash: 'abc',
        height: '43',
        tx_result: { responseBase: { error: { log: 'LINTEL_HALT:cap:MAX:too large' } } },
      },
    })));
    const result = await pollTransaction('abc', { rpcUrl: action.rpcUrl, fetchImpl, sleep: async () => undefined });
    expect(result.status).toBe('halted');
    expect(result.reason).toContain('LINTEL_HALT:cap:MAX:too large');
  });

  it('gives up after thirty seconds without inventing a hash', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      error: { code: -32603, message: 'Could not find tx result' },
    }), { status: 200 }));
    const result = await pollTransaction('abc', {
      rpcUrl: action.rpcUrl,
      fetchImpl,
      sleep: async () => undefined,
      now: () => 0,
    });
    expect(result.status).toBe('error');
    expect(result.reason).toContain('30 seconds');
    expect(result.hash).toBe('abc');
  });
});
