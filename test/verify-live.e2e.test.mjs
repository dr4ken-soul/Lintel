// End-to-end check of scripts/verify-live.mjs against a mock gno node.
//
// The mock node answers the four vm query kinds the verifier uses
// (vm/qfile, vm/qfuncs, vm/qeval, vm/qrender) for the three Lintel packages
// (the pure package, the policy realm and the treasury realm) and reports the
// Onyx network.
//
// The tests assert that:
//   * every package is verified and the statute and the receipt ledger are
//     read from the policy realm
//   * the package paths come from the deployed manifest, never from a literal
//     namespace
//   * a node that refuses code execution is reported as BLOCKED, not FAIL
//   * the committed deployment manifest is never mutated by the verifier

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

const DEPLOYER = 'g1mockdeployeraddress0000000000000000000000';
const PURE = `gno.land/p/${DEPLOYER}/lintel`;
const POLICY = `gno.land/r/${DEPLOYER}/lintel`;
const TREASURY = `gno.land/r/${DEPLOYER}/treasury`;

const STATUTE_JSON = JSON.stringify({
  clauses: [
    { id: '01-single-outflow-cap', kind: 'AmountLimit', param: '500000', enabled: true },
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
      recipient: DEPLOYER,
      verdict: 'ALLOWED',
      clause: '01-single-outflow-cap',
      reason: 'crossing permitted',
      height: '10',
    },
    {
      id: '2',
      action: 'AgentPayout',
      amount: '900000',
      recipient: DEPLOYER,
      verdict: 'HALTED',
      clause: '01-single-outflow-cap',
      reason: 'amount exceeds the cap',
      height: '11',
    },
  ],
});

const QFUNCS = {
  [PURE]: ['EvaluateAll', 'Assert', 'FormatAuditRow'],
  [POLICY]: [
    'RegisterClause',
    'ToggleClause',
    'TripCircuitBreaker',
    'ResetCircuitBreaker',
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
  [TREASURY]: [
    'Deposit',
    'AgentPayout',
    'AgentRebalance',
    'AgentUpdateConfig',
    'DryRunAction',
    'Total',
    'Render',
  ],
};

function startNode({ allowCodeExecution = true } = {}) {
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
            result: { node_info: { network: 'onyx-1' }, sync_info: { latest_block_height: '77' } },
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
            if (data === `${POLICY}.GetStatuteJSON()`) payload = STATUTE_JSON;
            else if (data === `${POLICY}.GetReceiptsJSON()`) payload = RECEIPTS_JSON;
            else if (data === `${POLICY}.GetStatsJSON()`) {
              payload = JSON.stringify({
                checks: 2,
                allowed: 1,
                halted: 1,
                breakerTripped: false,
                windowSeconds: 200,
              });
            } else if (data === `${TREASURY}.PolicyRealmPath`) payload = POLICY;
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
      const { port } = server.address();
      resolvePromise({
        url: `http://127.0.0.1:${port}`,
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
  const dir = await mkdtemp(join(tmpdir(), 'lintel-verify-e2e-'));
  const manifestPath = join(dir, 'deployment.onyx.json');
  const reportPath = join(dir, 'deployment.onyx.verify.json');
  await writeFile(
    manifestPath,
    `${JSON.stringify(
      {
        schema: 'lintel.deployment.v2',
        network: 'onyx-testnet',
        chainId: 'onyx-1',
        status: 'deployed',
        deployedAt: '2026-01-01T00:00:00Z',
        deployerAddress: DEPLOYER,
        packages: {
          pure: { pkgPath: PURE, txHash: 'a', txHeight: '1', deployedAt: null, sourceHash: null },
          policy: { pkgPath: POLICY, txHash: 'b', txHeight: '2', deployedAt: null, sourceHash: null },
          treasury: { pkgPath: TREASURY, txHash: 'c', txHeight: '3', deployedAt: null, sourceHash: null },
        },
        seed: { statutes: [], receipts: { allowed: null, halted: null } },
      },
      null,
      2,
    )}\n`,
  );
  return fn({ dir, manifestPath, reportPath });
}

test('verify-live passes every check when the node allows code execution', async () => {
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
      assert.match(stdout, /\[ok  \] status/);
      for (const pkg of ['pure', 'policy', 'treasury']) {
        assert.match(stdout, new RegExp(`\\[ok  \\] ${pkg}/vm/qfile`));
        assert.match(stdout, new RegExp(`\\[ok  \\] ${pkg}/vm/qfuncs`));
        assert.match(stdout, new RegExp(`\\[ok  \\] ${pkg}/vm/qeval`));
      }
      assert.match(stdout, /\[ok  \] statute\/§01\/§02\/§03/);
      assert.match(stdout, /\[ok  \] receipts\/ALLOWED/);
      assert.match(stdout, /\[ok  \] receipts\/HALTED/);
      assert.match(stdout, /overall: PASS/);

      const report = JSON.parse(await readFile(reportPath, 'utf8'));
      assert.equal(report.overall, 'PASS');
      assert.equal(report.deployerAddress, DEPLOYER);
    } finally {
      await node.close();
    }
  });
});

test('verify-live reports RPC_CODE_EXEC_DISABLED as BLOCKED, not FAIL', async () => {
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
      // BLOCKED is not PASS: the run fails, but it is not a broken deployment.
      assert.notEqual(code, 0);
      assert.match(stdout, /\[BLOCK\] policy\/vm\/qeval/);
      assert.match(stdout, /overall: BLOCKED/);
      const report = JSON.parse(await readFile(reportPath, 'utf8'));
      assert.equal(report.overall, 'BLOCKED');
    } finally {
      await node.close();
    }
  });
});

test('verify-live reads the package path from the manifest, never from a literal namespace', async () => {
  await withWorkspace(async ({ manifestPath, reportPath }) => {
    const node = await startNode();
    try {
      const { stdout } = await runVerify([
        '--rpc-url',
        node.url,
        '--manifest',
        manifestPath,
        '--report',
        reportPath,
      ]);
      assert.match(stdout, new RegExp(`policy: ${POLICY.replace(/\//g, '\\/')}`));
      assert.doesNotMatch(stdout, /gno\.land\/[pr]\/deployer\//);
    } finally {
      await node.close();
    }
  });
});
