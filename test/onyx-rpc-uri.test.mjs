// Tests for the URI-transport fallback in scripts/lib/onyx-rpc.mjs.
//
// Some sandboxes and proxies block the JSON-RPC POST transport while allowing
// GET. The client must then fall back to GET /abci_query?path="..."&data="<base64>".

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { OnyxRpc, RpcError, RPC_CODE_EXEC_DISABLED } from '../scripts/lib/onyx-rpc.mjs';

function startServer(handler) {
  return new Promise((resolvePromise) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      resolvePromise({
        url: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

test('the URI transport is used when POST is refused', async () => {
  let uriHits = 0;
  const node = await startServer((req, res) => {
    if (req.method === 'POST') {
      req.resume();
      req.on('end', () => {
        res.writeHead(405, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'method not allowed' } }));
      });
      return;
    }
    uriHits += 1;
    const url = new URL(req.url, 'http://localhost');
    assert.equal(url.pathname, '/abci_query');
    assert.equal(url.searchParams.get('path'), 'vm/qfile');
    const data = Buffer.from(url.searchParams.get('data'), 'base64').toString('utf8');
    assert.equal(data, 'gno.land/r/deployer/lintel');
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        jsonrpc: '2.0',
        id: '',
        result: {
          response: {
            ResponseBase: {
              Error: null,
              Data: Buffer.from('lintel.gno\n', 'utf8').toString('base64'),
            },
          },
        },
      }),
    );
  });
  try {
    const rpc = new OnyxRpc({ rpcUrl: node.url });
    const files = await rpc.qfile('gno.land/r/deployer/lintel');
    assert.match(files, /lintel\.gno/);
    assert.equal(uriHits, 1);
  } finally {
    await node.close();
  }
});

test('the URI transport surfaces RPC_CODE_EXEC_DISABLED', async () => {
  const node = await startServer((req, res) => {
    if (req.method === 'POST') {
      req.resume();
      req.on('end', () => {
        res.writeHead(405, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'nope' } }));
      });
      return;
    }
    res.writeHead(403, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        jsonrpc: '2.0',
        id: '',
        error: {
          code: -32603,
          message: 'query "vm/qrender" runs code, which this node does not allow over RPC (rpc.allow_code_execution = false)',
        },
      }),
    );
  });
  try {
    const rpc = new OnyxRpc({ rpcUrl: node.url });
    await assert.rejects(
      () => rpc.qrender('gno.land/r/deployer/lintel', ''),
      (err) => err instanceof RpcError && err.code === RPC_CODE_EXEC_DISABLED,
    );
  } finally {
    await node.close();
  }
});
