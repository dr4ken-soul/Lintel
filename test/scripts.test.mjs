// Tests for the Lintel Onyx script layer.
//
// The RPC client is exercised against a local mock node that mimics the gno
// JSON-RPC surface (abci_query with base64 data, module payloads under
// ResponseBase.Data, and the rpc.allow_code_execution = false refusal).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OnyxRpc, RpcError, RPC_CODE_EXEC_DISABLED, encodeData, decodeData } from '../scripts/lib/onyx-rpc.mjs';
import { updateManifest } from '../scripts/lib/manifest.mjs';

function startMockNode(handler) {
  return new Promise((resolvePromise) => {
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        const request = JSON.parse(body || '{}');
        const result = handler(request);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(result));
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolvePromise({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

function base64(text) {
  return Buffer.from(text, 'utf8').toString('base64');
}

test('encodeData and decodeData round-trip', () => {
  const encoded = encodeData('gno.land/r/deployer/lintel');
  assert.equal(decodeData(encoded), 'gno.land/r/deployer/lintel');
  assert.equal(decodeData(''), '');
  assert.equal(decodeData(null), '');
});

test('status reports the node network', async () => {
  const node = await startMockNode(() => ({
    jsonrpc: '2.0',
    id: 1,
    result: { node_info: { network: 'onyx-1' }, sync_info: { latest_block_height: '42' } },
  }));
  try {
    const rpc = new OnyxRpc({ rpcUrl: node.url });
    const status = await rpc.status();
    assert.equal(status.node_info.network, 'onyx-1');
  } finally {
    await node.close();
  }
});

test('vm/qfile, vm/qeval and vm/qrender return the decoded payload', async () => {
  const seen = [];
  const node = await startMockNode((request) => {
    seen.push(request);
    const path = request.params.path;
    const data = decodeData(request.params.data);
    let payload = '';
    if (path === 'vm/qfile') payload = 'lintel.gno\ngnomod.toml\n';
    else if (path === 'vm/qeval') payload = `data: ${data}\n`;
    else if (path === 'vm/qrender') payload = '# Lintel\n';
    return {
      jsonrpc: '2.0',
      id: request.id,
      result: { response: { ResponseBase: { Error: null, Data: base64(payload), Events: null, Log: '', Info: '' } } },
    };
  });
  try {
    const rpc = new OnyxRpc({ rpcUrl: node.url });
    const files = await rpc.qfile('gno.land/r/deployer/lintel');
    assert.match(files, /lintel\.gno/);

    const value = await rpc.qeval('gno.land/r/deployer/lintel', 'GetStatsJSON()');
    assert.match(value, /GetStatsJSON\(\)/);

    const rendered = await rpc.qrender('gno.land/r/deployer/lintel', '');
    assert.match(rendered, /Lintel/);

    // data must travel base64-encoded over JSON-RPC
    for (const request of seen) {
      assert.notEqual(request.params.data, 'gno.land/r/deployer/lintel');
    }
  } finally {
    await node.close();
  }
});

test('a node with rpc.allow_code_execution = false yields RPC_CODE_EXEC_DISABLED', async () => {
  const node = await startMockNode((request) => ({
    jsonrpc: '2.0',
    id: request.id,
    error: {
      code: -32603,
      message:
        'query "vm/qeval" runs code, which this node does not allow over RPC (rpc.allow_code_execution = false)',
    },
  }));
  try {
    const rpc = new OnyxRpc({ rpcUrl: node.url });
    await assert.rejects(
      () => rpc.qeval('gno.land/r/deployer/lintel', 'GetStatsJSON()'),
      (err) => err instanceof RpcError && err.code === RPC_CODE_EXEC_DISABLED,
    );
    await assert.rejects(
      () => rpc.qrender('gno.land/r/deployer/lintel', ''),
      (err) => err instanceof RpcError && err.code === RPC_CODE_EXEC_DISABLED,
    );
  } finally {
    await node.close();
  }
});

test('a failed abci_query inside ResponseBase.Error is surfaced as RPC_QUERY_FAILED', async () => {
  const node = await startMockNode((request) => ({
    jsonrpc: '2.0',
    id: request.id,
    result: { response: { ResponseBase: { Error: 'package not found', Data: null } } },
  }));
  try {
    const rpc = new OnyxRpc({ rpcUrl: node.url });
    await assert.rejects(
      () => rpc.qfile('gno.land/r/deployer/missing'),
      (err) => err instanceof RpcError && err.code === 'RPC_QUERY_FAILED',
    );
  } finally {
    await node.close();
  }
});

test('the manifest is written and records a blocked live check', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lintel-manifest-'));
  const manifestPath = join(dir, 'deployment.onyx.json');
  const seedPath = join(dir, 'seed.json');
  await writeFile(
    seedPath,
    JSON.stringify({
      calls: [
        { label: 'statute:a', kind: 'statute', pkgpath: 'gno.land/r/deployer/lintel', func: 'RegisterClause', args: ['a'] },
        { label: 'receipt:allowed', kind: 'receipt-allowed', pkgpath: 'gno.land/r/deployer/lintel', func: 'CheckAndRecord', args: ['x'] },
        { label: 'receipt:halted', kind: 'receipt-halted', pkgpath: 'gno.land/r/deployer/lintel', func: 'RecordRefusal', args: ['y'] },
      ],
      queries: [
        { label: 'statutes', pkgpath: 'gno.land/r/deployer/lintel', expr: 'GetStatuteJSON()' },
      ],
    }),
  );

  const node = await startMockNode((request) => ({
    jsonrpc: '2.0',
    id: request.id,
    error: {
      code: -32603,
      message: 'query "vm/qeval" runs code, which this node does not allow over RPC (rpc.allow_code_execution = false)',
    },
  }));
  try {
    const { manifest } = await updateManifest({
      manifestPath,
      seedPath,
      rpcUrl: node.url,
      chainId: 'onyx-1',
      deployerAddress: 'g1abc',
      seedTxHashes: { 'statute:a': 'tx1', 'receipt:allowed': 'tx2', 'receipt:halted': 'tx3' },
    });
    assert.equal(manifest.chainId, 'onyx-1');
    assert.equal(manifest.deployerAddress, 'g1abc');
    assert.equal(manifest.seed.statutes.length, 1);
    assert.equal(manifest.seed.receipts.allowed.txHash, 'tx2');
    assert.equal(manifest.seed.receipts.halted.txHash, 'tx3');
    assert.equal(manifest.verification.status, 'blocked');
    assert.equal(manifest.verification.checks[0].code, RPC_CODE_EXEC_DISABLED);

    const onDisk = JSON.parse(await readFile(manifestPath, 'utf8'));
    assert.equal(onDisk.verification.status, 'blocked');
  } finally {
    await node.close();
  }
});
