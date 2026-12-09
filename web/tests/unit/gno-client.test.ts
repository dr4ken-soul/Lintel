import { describe, expect, it, vi } from 'vitest';
import {
  OnyxRpc,
  OnyxRpcError,
  RPC_CODE_EXEC_DISABLED,
  RPC_QUERY_FAILED,
  RPC_TRANSPORT_ERROR,
  encodeQueryData,
  decodeQueryData,
} from '@/lib/gno/client';

function jsonResponse(body: unknown, init: { status?: number } = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('encode/decodeQueryData', () => {
  it('round-trips a UTF-8 payload through base64', () => {
    const encoded = encodeQueryData('GetStatuteJSON()');
    expect(encoded).toBe('R2V0U3RhdHV0ZUpTT04oKQ==');
    expect(decodeQueryData(encoded)).toBe('GetStatuteJSON()');
  });

  it('treats empty and null payloads as an empty string', () => {
    expect(decodeQueryData('')).toBe('');
    expect(decodeQueryData(null)).toBe('');
  });
});

describe('OnyxRpc', () => {
  it('sends a JSON-RPC 2.0 status request and returns the result', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ jsonrpc: '2.0', id: 1, result: { node_info: { network: 'onyx-1' } } }));
    const rpc = new OnyxRpc({ rpcUrl: 'https://rpc.example:443', fetchImpl });

    const status = await rpc.status();

    expect(status.node_info?.network).toBe('onyx-1');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://rpc.example:443');
    const body = JSON.parse(String(init.body));
    expect(body.jsonrpc).toBe('2.0');
    expect(body.method).toBe('status');
  });

  it('reports a transport failure as RPC_TRANSPORT_ERROR', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('socket hang up');
    });
    const rpc = new OnyxRpc({ rpcUrl: 'https://rpc.example:443', fetchImpl });

    await expect(rpc.status()).rejects.toMatchObject({ code: RPC_TRANSPORT_ERROR });
  });

  it('maps a node refusal of code execution to RPC_CODE_EXEC_DISABLED', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        jsonrpc: '2.0',
        id: 1,
        error: { code: -32000, message: 'this node does not allow over RPC: rpc.allow_code_execution = false' },
      }),
    );
    const rpc = new OnyxRpc({ rpcUrl: 'https://rpc.example:443', fetchImpl });

    await expect(rpc.qeval('gno.land/r/demo/lintel', 'GetStatuteJSON()')).rejects.toMatchObject({
      code: RPC_CODE_EXEC_DISABLED,
    });
  });

  it('maps any other RPC error to RPC_QUERY_FAILED', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'method not found' } }),
    );
    const rpc = new OnyxRpc({ rpcUrl: 'https://rpc.example:443', fetchImpl });

    await expect(rpc.status()).rejects.toMatchObject({ code: RPC_QUERY_FAILED });
  });

  it('decodes the base64 payload of an abci_query response', async () => {
    const payload = Buffer.from('{"clauses":[]}', 'utf8').toString('base64');
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        jsonrpc: '2.0',
        id: 1,
        result: { response: { ResponseBase: { Data: payload } } },
      }),
    );
    const rpc = new OnyxRpc({ rpcUrl: 'https://rpc.example:443', fetchImpl });

    const text = await rpc.qeval('gno.land/r/demo/lintel', 'GetStatuteJSON()');

    expect(text).toBe('{"clauses":[]}');
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.method).toBe('abci_query');
    expect(body.params.path).toBe('vm/qeval');
    expect(body.params.data).toBe(Buffer.from('gno.land/r/demo/lintel.GetStatuteJSON()', 'utf8').toString('base64'));
  });

  it('surfaces an error embedded in an otherwise successful abci_query response', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        jsonrpc: '2.0',
        id: 1,
        result: { response: { ResponseBase: { Error: 'unknown package' } } },
      }),
    );
    const rpc = new OnyxRpc({ rpcUrl: 'https://rpc.example:443', fetchImpl });

    await expect(rpc.qrender('gno.land/r/demo/lintel')).rejects.toBeInstanceOf(OnyxRpcError);
  });

  it('builds a qrender path with the requested render sub-path', async () => {
    const payload = Buffer.from('rendered', 'utf8').toString('base64');
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ jsonrpc: '2.0', id: 1, result: { response: { ResponseBase: { Data: payload } } } }),
    );
    const rpc = new OnyxRpc({ rpcUrl: 'https://rpc.example:443', fetchImpl });

    await rpc.qrender('gno.land/r/demo/lintel', 'statute');

    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(Buffer.from(body.params.data, 'base64').toString('utf8')).toBe('gno.land/r/demo/lintel:statute');
  });
});

describe('OnyxRpc error detail', () => {
  it('prefers the node log over the bare error type', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        jsonrpc: '2.0',
        id: 1,
        result: {
          response: {
            ResponseBase: {
              Error: { '@type': '/vm.InvalidPkgPathError' },
              Log: 'package not found: gno.land/r/demo/boards',
              Data: null,
            },
          },
        },
      }),
    );
    const rpc = new OnyxRpc({ rpcUrl: 'https://rpc.example:443', fetchImpl });

    await expect(rpc.qeval('gno.land/r/demo/boards', 'GetBoardJSON()')).rejects.toMatchObject({
      message: expect.stringContaining('package not found'),
      code: RPC_QUERY_FAILED,
    });
  });
});
