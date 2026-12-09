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
import {
  OnyxRpc,
  RpcError,
  RPC_CODE_EXEC_DISABLED,
  encodeData,
  decodeData,
  DEFAULT_RPC_URLS,
  resolveRpcUrls,
} from '../scripts/lib/onyx-rpc.mjs';
import {
  updateManifest,
  recordDeployment,
  packagePathsFor,
  loadSeedPlan,
  placeholderValues,
  resolvePlaceholders,
} from '../scripts/lib/manifest.mjs';

const DEPLOYER = 'g1mockdeployeraddress0000000000000000000000';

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

test('the RPC endpoint list keeps the official endpoint first and the BonyNode alternative second', () => {
  assert.equal(DEFAULT_RPC_URLS.length, 2);
  assert.match(DEFAULT_RPC_URLS[0], /rpc\.onyx\.testnets\.gno\.land/);
  assert.match(DEFAULT_RPC_URLS[1], /bonynode\.online/);

  const list = resolveRpcUrls({});
  assert.deepEqual(list, DEFAULT_RPC_URLS);
  assert.deepEqual(resolveRpcUrls({ rpcUrl: 'https://first.test' }).slice(0, 1), ['https://first.test']);
});

test('the package paths are derived from the deployer address', () => {
  const paths = packagePathsFor(DEPLOYER);
  assert.equal(paths.pure, `gno.land/p/${DEPLOYER}/lintel`);
  assert.equal(paths.policy, `gno.land/r/${DEPLOYER}/lintel`);
  assert.equal(paths.treasury, `gno.land/r/${DEPLOYER}/treasury`);
  assert.equal(packagePathsFor(''), null);
});

test('the seed plan placeholders resolve to the deployer paths', async () => {
  const values = placeholderValues({ DEPLOYER_ADDRESS: DEPLOYER });
  assert.equal(values.POLICY_PKG, `gno.land/r/${DEPLOYER}/lintel`);
  assert.equal(values.TREASURY_PKG, `gno.land/r/${DEPLOYER}/treasury`);
  assert.equal(values.PURE_PKG, `gno.land/p/${DEPLOYER}/lintel`);
  assert.equal(values.AGENT_ADDR, DEPLOYER);
  assert.equal(
    resolvePlaceholders('{POLICY_PKG}/{AGENT_ADDR}', values),
    `gno.land/r/${DEPLOYER}/lintel/${DEPLOYER}`,
  );
  // an unknown placeholder is left alone rather than silently emptied
  assert.equal(resolvePlaceholders('{NOPE}', values), '{NOPE}');

  const dir = await mkdtemp(join(tmpdir(), 'lintel-plan-'));
  const seedPath = join(dir, 'seed.json');
  await writeFile(
    seedPath,
    JSON.stringify({
      calls: [
        { label: 'a', kind: 'statute', pkgpath: '{POLICY_PKG}', func: 'RegisterClause', args: ['{AGENT_ADDR}'] },
      ],
      queries: [{ label: 'q', pkgpath: '{POLICY_PKG}', expr: 'GetStatuteJSON()' }],
    }),
  );
  const plan = await loadSeedPlan(seedPath, { DEPLOYER_ADDRESS: DEPLOYER });
  assert.equal(plan.calls[0].pkgpath, `gno.land/r/${DEPLOYER}/lintel`);
  assert.deepEqual(plan.calls[0].args, [DEPLOYER]);
  assert.equal(plan.queries[0].pkgpath, `gno.land/r/${DEPLOYER}/lintel`);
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
    const files = await rpc.qfile(`gno.land/r/${DEPLOYER}/lintel`);
    assert.match(files, /lintel\.gno/);

    const value = await rpc.qeval(`gno.land/r/${DEPLOYER}/lintel`, 'GetStatsJSON()');
    assert.match(value, /GetStatsJSON\(\)/);

    const rendered = await rpc.qrender(`gno.land/r/${DEPLOYER}/lintel`, '');
    assert.match(rendered, /Lintel/);

    // data must travel base64-encoded over JSON-RPC
    for (const request of seen) {
      assert.notEqual(request.params.data, `gno.land/r/${DEPLOYER}/lintel`);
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
      () => rpc.qeval(`gno.land/r/${DEPLOYER}/lintel`, 'GetStatsJSON()'),
      (err) => err instanceof RpcError && err.code === RPC_CODE_EXEC_DISABLED,
    );
    await assert.rejects(
      () => rpc.qrender(`gno.land/r/${DEPLOYER}/lintel`, ''),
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
      () => rpc.qfile('gno.land/r/g1missing/missing'),
      (err) => err instanceof RpcError && err.code === 'RPC_QUERY_FAILED',
    );
  } finally {
    await node.close();
  }
});

test('the balance probe reads the ugnot balance of an account', async () => {
  const node = await startMockNode((request) => ({
    jsonrpc: '2.0',
    id: request.id,
    result: {
      response: {
        ResponseBase: {
          Error: null,
          Data: base64(JSON.stringify([{ denom: 'ugnot', amount: '123456' }])),
        },
      },
    },
  }));
  try {
    const rpc = new OnyxRpc({ rpcUrl: node.url });
    assert.equal(await rpc.balance(DEPLOYER), 123456);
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
        {
          label: 'statute:a',
          kind: 'statute',
          pkgpath: '{POLICY_PKG}',
          func: 'RegisterClause',
          args: ['a'],
        },
        {
          label: 'receipt:allowed',
          kind: 'receipt-allowed',
          pkgpath: '{POLICY_PKG}',
          func: 'CheckAndRecord',
          args: ['x'],
        },
        {
          label: 'receipt:halted',
          kind: 'receipt-halted',
          pkgpath: '{POLICY_PKG}',
          func: 'CheckAndRecord',
          args: ['y'],
        },
      ],
      queries: [
        { label: 'statutes', pkgpath: '{POLICY_PKG}', expr: 'GetStatuteJSON()' },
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
      deployerAddress: DEPLOYER,
      seedTxHashes: {
        'statute:a': { txHash: 'tx1', txHeight: '11', timestamp: '2026-01-01T00:00:00Z' },
        'receipt:allowed': { txHash: 'tx2', txHeight: '12', timestamp: '2026-01-01T00:00:01Z' },
        'receipt:halted': { txHash: 'tx3', txHeight: '13', timestamp: '2026-01-01T00:00:02Z' },
      },
    });
    assert.equal(manifest.chainId, 'onyx-1');
    assert.equal(manifest.deployerAddress, DEPLOYER);
    assert.equal(manifest.packages.policy.pkgPath, `gno.land/r/${DEPLOYER}/lintel`);
    assert.equal(manifest.packages.treasury.pkgPath, `gno.land/r/${DEPLOYER}/treasury`);
    assert.equal(manifest.packages.pure.pkgPath, `gno.land/p/${DEPLOYER}/lintel`);
    assert.equal(manifest.seed.statutes.length, 1);
    assert.equal(manifest.seed.statutes[0].txHash, 'tx1');
    assert.equal(manifest.seed.statutes[0].txHeight, '11');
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

test('the deployment record stores the transaction hashes, heights and paths', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lintel-deploy-record-'));
  const manifestPath = join(dir, 'deployment.onyx.json');
  const { manifest } = await recordDeployment({
    manifestPath,
    deployerAddress: DEPLOYER,
    chainId: 'onyx-1',
    packages: {
      pure: 'hashPure 101',
      policy: 'hashPolicy 102',
      treasury: 'hashTreasury 103',
    },
    deployedAt: '2026-01-01T00:00:00Z',
  });
  assert.equal(manifest.deployerAddress, DEPLOYER);
  assert.equal(manifest.packages.pure.pkgPath, `gno.land/p/${DEPLOYER}/lintel`);
  assert.equal(manifest.packages.pure.txHash, 'hashPure');
  assert.equal(manifest.packages.pure.txHeight, '101');
  assert.equal(manifest.packages.policy.txHash, 'hashPolicy');
  assert.equal(manifest.packages.policy.txHeight, '102');
  assert.equal(manifest.packages.treasury.txHash, 'hashTreasury');
  assert.equal(manifest.packages.treasury.txHeight, '103');
  assert.equal(manifest.deployedAt, '2026-01-01T00:00:00Z');
});
