// Strict end-to-end checks of scripts/verify-live.mjs against a mock gno node.
//
// The mock node answers the four vm query kinds the verifier uses
// (vm/qfile, vm/qfuncs, vm/qeval, vm/qrender) for the three Lintel packages
// (pure, policy realm, treasury realm) and reports the Onyx network.
//
// The tests assert that:
//   * every package is verified with qfile, qfuncs, qeval and qrender
//   * the statute carries §01, §02 and §03 and the ledger carries one ALLOWED
//     and one HALTED receipt
//   * the run exits non-zero unless the overall result is PASS
//   * the committed deployment manifest is never mutated by the verifier;
//     the results land in data/deployment.onyx.verify.json

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(fileURLToPath(import.meta.url), '..', '..');
const verifyScript = join(repoRoot, 'scripts', 'verify-live.mjs');

const PURE = 'gno.land/p/deployer/lintel';
const POLICY = 'gno.land/r/deployer/lintel';
const TREASURY = 'gno.land/r/deployer/treasury';

const STATUTE_JSON = JSON.stringify({
  clauses: [
    { id: '01-amount-cap', kind: 'AmountLimit', param: '500000', enabled: true },
    { id: '02-recipient-allowlist', kind: 'RecipientAllowlist', param: '', enabled: true },
    { id: '03-window-reserve-floor', kind: 'ReserveFloor', param: '5000', enabled: true },
  ],
});

const RECEIPTS_JSON = JSON.stringify({
  receipts: [
    {
      id: '1',
      action: 'AgentPayout',
      amount: '100000',
      recipient: 'g1abc',
      verdict: 'ALLOWED',
      clause: '01-amount-cap',
      reason: 'crossing permitted',
      height: '10',
    },
    {
      id: '2',
      action: 'AgentPayout',
      amount: '900000',
      recipient: 'g1abc',
      verdict: 'HALTED',
      clause: '01-amount-cap',
      reason: 'amount exceeds the cap',
      height: '11',
    },
  ],
});

const QFUNCS = {
  [PURE]: ['EvaluateAll', 'Assert', 'FormatAuditRow'],
  [POLICY]: [
    'RegisterClause',
    'CheckAndRecord',
    'CheckAndRecordResult',
    'SimulateCheck',
    'SimulateCheckWithSpent',
    'SimulateCandidateClause',
    'GetStatuteJSON',
    'GetReceiptsJSON',
    'GetStatsJSON',
    'Render',
  ],
  [TREASURY]: ['Deposit', 'AgentPayout', 'AgentRebalance', 'AgentUpdateConfig', 'DryRunAction', 'Total', 'Render'],
};

function startNode({
  allowCodeExecution = true,
  receipts = RECEIPTS_JSON,
  statute = STATUTE_JSON,
  network = 'onyx-1',
} = {}) {
  return new Promise((resolvePromise) => {
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        const request = JSON.parse(body || '{}');
        let response;
        if (request.method === 'status') {
          response = {
            jsonrpc: '2.0',
            id: request.id,
            result: { node_info: { network }, sync_info: { latest_block_height: '77' } },
          };
        } else if (!allowCodeExecution && ['vm/qeval', 'vm/qrender'].includes(request.params.path)) {
          response = {
            jsonrpc: '2.0',
            id: request.id,
            error: {
              code: -32603,
              message: `query "${request.params.path}" runs code, which this node does not allow over RPC (rpc.allow_code_execution = false)`,
            },
          };
        } else {
          const path = request.params.path;
          const data = Buffer.from(request.params.data || '', 'base64').toString('utf8');
          let payload = '';
          if (path === 'vm/qfile') {
            payload = 'lintel.gno\ngnomod.toml\n';
          } else if (path === 'vm/qfuncs') {
            const names = QFUNCS[data] || [];
            payload = JSON.stringify(names.map((name) => ({ FuncName: name, Params: null, Results: null })));
          } else if (path === 'vm/qeval') {
            if (data === `${POLICY}.GetStatuteJSON()`) payload = statute;
            else if (data === `${POLICY}.GetReceiptsJSON()`) payload = receipts;
            else if (data === `${POLICY}.GetStatsJSON()`) {
              payload = JSON.stringify({ checks: 2, allowed: 1, halted: 1, breakerTripped: false, windowSeconds: 200 });
            } else if (data === `${TREASURY}.Render("")`) payload = '# Lintel vault\n';
            else if (data === `${PURE}.HaltPrefix`) payload = 'LINTEL_HALT:';
            else payload = `echo: ${data}`;
          } else if (path === 'vm/qrender') {
            payload = data.startsWith(TREASURY) ? '# Lintel vault\n' : '# Lintel statute\n';
          }
          response = {
            jsonrpc: '2.0',
            id: request.id,
            result: {
              response: {
                ResponseBase: {
                  Error: null,
                  Data: Buffer.from(payload, 'utf8').toString('base64'),
                },
              },
            },
          };
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(response));
      });
    });
    server.listen(0, '127.0.0.1', () => {
      resolvePromise({
        url: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

function runVerify(args) {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [verifyScript, ...args], { cwd: repoRoot });
    let stdout = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stdout += chunk;
    });
    child.on('close', (code) => resolvePromise({ code, stdout }));
  });
}

async function withWorkspace(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'lintel-verify-strict-'));
  const manifestPath = join(dir, 'deployment.onyx.json');
  const reportPath = join(dir, 'deployment.onyx.verify.json');
  const manifest = {
    schema: 'lintel.deployment.v2',
    network: 'onyx-testnet',
    chainId: 'onyx-1',
    status: 'not-deployed',
    deployedAt: null,
    deployerAddress: null,
    packages: {
      pure: { pkgPath: PURE, txHash: null, txHeight: null, deployedAt: null, sourceHash: null },
      policy: { pkgPath: POLICY, txHash: null, txHeight: null, deployedAt: null, sourceHash: null },
      treasury: { pkgPath: TREASURY, txHash: null, txHeight: null, deployedAt: null, sourceHash: null },
    },
    seed: { statutes: [], receipts: { allowed: null, halted: null } },
  };
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return fn({ dir, manifestPath, reportPath, manifest });
}

test('verify-live checks all three packages and the statute and receipt ledger', async () => {
  await withWorkspace(async ({ manifestPath, reportPath }) => {
    const node = await startNode();
    try {
      const { code, stdout } = await runVerify([
        '--rpc-url',
        node.url,
        '--manifest',
        manifestPath,
        '--report',
        reportPath,
      ]);
      assert.equal(code, 0, stdout);
      assert.match(stdout, /overall: PASS/);

      for (const pkg of ['pure', 'policy', 'treasury']) {
        assert.match(stdout, new RegExp(`\\[ok  \\] ${pkg}/vm/qfile`));
        assert.match(stdout, new RegExp(`\\[ok  \\] ${pkg}/vm/qfuncs`));
        assert.match(stdout, new RegExp(`\\[ok  \\] ${pkg}/vm/qeval`));
      }
      assert.match(stdout, /\[ok  \] policy\/vm\/qrender/);
      assert.match(stdout, /\[ok  \] treasury\/vm\/qrender/);
      assert.match(stdout, /\[ok  \] statute\/§01\/§02\/§03/);
      assert.match(stdout, /\[ok  \] receipts\/ALLOWED/);
      assert.match(stdout, /\[ok  \] receipts\/HALTED/);

      const report = JSON.parse(await readFile(reportPath, 'utf8'));
      assert.equal(report.overall, 'PASS');
      assert.equal(report.chainId, 'onyx-1');
      assert.ok(report.checks.length >= 12);
      assert.ok(report.checks.every((check) => check.status === 'PASS'));
    } finally {
      await node.close();
    }
  });
});

test('verify-live never mutates the committed deployment manifest', async () => {
  await withWorkspace(async ({ manifestPath, reportPath }) => {
    const before = await readFile(manifestPath, 'utf8');
    const node = await startNode();
    try {
      const { code } = await runVerify([
        '--rpc-url',
        node.url,
        '--manifest',
        manifestPath,
        '--report',
        reportPath,
      ]);
      assert.equal(code, 0);
      const after = await readFile(manifestPath, 'utf8');
      assert.equal(after, before);
      const manifest = JSON.parse(after);
      assert.equal(manifest.status, 'not-deployed');
      assert.equal(manifest.packages.policy.txHash, null);
      assert.equal(manifest.verification, undefined);
    } finally {
      await node.close();
    }
  });
});

test('verify-live exits non-zero when the ledger has no HALTED receipt', async () => {
  await withWorkspace(async ({ manifestPath, reportPath }) => {
    const receipts = JSON.stringify({
      receipts: [
        {
          id: '1',
          action: 'AgentPayout',
          amount: '100000',
          recipient: 'g1abc',
          verdict: 'ALLOWED',
          clause: '01-amount-cap',
          reason: 'crossing permitted',
          height: '10',
        },
      ],
    });
    const node = await startNode({ receipts });
    try {
      const { code, stdout } = await runVerify([
        '--rpc-url',
        node.url,
        '--manifest',
        manifestPath,
        '--report',
        reportPath,
      ]);
      assert.notEqual(code, 0);
      assert.match(stdout, /overall: FAIL/);
      const report = JSON.parse(await readFile(reportPath, 'utf8'));
      assert.equal(report.overall, 'FAIL');
    } finally {
      await node.close();
    }
  });
});

test('verify-live exits non-zero when the statute misses a section', async () => {
  await withWorkspace(async ({ manifestPath, reportPath }) => {
    const statute = JSON.stringify({
      clauses: [
        { id: '01-amount-cap', kind: 'AmountLimit', param: '500000', enabled: true },
        { id: '02-recipient-allowlist', kind: 'RecipientAllowlist', param: '', enabled: true },
      ],
    });
    const node = await startNode({ statute });
    try {
      const { code, stdout } = await runVerify([
        '--rpc-url',
        node.url,
        '--manifest',
        manifestPath,
        '--report',
        reportPath,
      ]);
      assert.notEqual(code, 0);
      assert.match(stdout, /overall: FAIL/);
      const report = JSON.parse(await readFile(reportPath, 'utf8'));
      const section = report.checks.find((check) => check.name === 'statute/§01/§02/§03');
      assert.equal(section.status, 'FAIL');
    } finally {
      await node.close();
    }
  });
});

test('verify-live exits non-zero when code execution is disabled', async () => {
  await withWorkspace(async ({ manifestPath, reportPath }) => {
    const node = await startNode({ allowCodeExecution: false });
    try {
      const { code, stdout } = await runVerify([
        '--rpc-url',
        node.url,
        '--manifest',
        manifestPath,
        '--report',
        reportPath,
      ]);
      assert.notEqual(code, 0);
      assert.match(stdout, /overall: BLOCKED/);
      const report = JSON.parse(await readFile(reportPath, 'utf8'));
      assert.equal(report.overall, 'BLOCKED');
    } finally {
      await node.close();
    }
  });
});

test('verify-live fails when the node reports another network', async () => {
  await withWorkspace(async ({ manifestPath, reportPath }) => {
    const node = await startNode({ network: 'other-1' });
    try {
      const { code, stdout } = await runVerify([
        '--rpc-url',
        node.url,
        '--manifest',
        manifestPath,
        '--report',
        reportPath,
      ]);
      assert.notEqual(code, 0);
      assert.match(stdout, /overall: FAIL/);
    } finally {
      await node.close();
    }
  });
});

test('verify-live refuses a chain id other than onyx-1', async () => {
  await withWorkspace(async ({ manifestPath, reportPath }) => {
    const node = await startNode();
    try {
      const { code, stdout } = await runVerify([
        '--rpc-url',
        node.url,
        '--chain-id',
        'gnoland-1',
        '--manifest',
        manifestPath,
        '--report',
        reportPath,
      ]);
      assert.notEqual(code, 0);
      assert.match(stdout, /onyx-1/);
    } finally {
      await node.close();
    }
  });
});
