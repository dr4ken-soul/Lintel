// Tests for the status URI-transport fallback in scripts/lib/onyx-rpc.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { OnyxRpc, RpcError } from '../scripts/lib/onyx-rpc.mjs';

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

test('status falls back to GET /status when POST is refused', async () => {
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
    assert.equal(req.url, '/status');
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        jsonrpc: '2.0',
        id: '',
        result: { node_info: { network: 'onyx-1' }, sync_info: { latest_block_height: '9' } },
      }),
    );
  });
  try {
    const rpc = new OnyxRpc({ rpcUrl: node.url });
    const status = await rpc.status();
    assert.equal(status.node_info.network, 'onyx-1');
    assert.equal(status.sync_info.latest_block_height, '9');
    assert.equal(uriHits, 1);
  } finally {
    await node.close();
  }
});

test('status reports a transport failure when both transports are blocked', async () => {
  const node = await startServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('blocked');
    });
  });
  try {
    const rpc = new OnyxRpc({ rpcUrl: node.url });
    await assert.rejects(
      () => rpc.status(),
      (err) => err instanceof RpcError && err.code === 'RPC_TRANSPORT_ERROR',
    );
  } finally {
    await node.close();
  }
});
