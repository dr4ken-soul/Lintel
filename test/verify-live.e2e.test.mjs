// End-to-end check of scripts/verify-live.mjs against a mock gno node.
//
// Runs the real script twice against a local JSON-RPC node: once with code
// execution allowed, once with vm/qeval and vm/qrender refused
// (rpc.allow_code_execution = false).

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

function startNode({ allowCodeExecution }) {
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
            result: { node_info: { network: 'onyx-1' }, sync_info: { latest_block_height: '7' } },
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
          const payload = request.params.path === 'vm/qfile' ? 'lintel.gno\n' : '# Lintel\n';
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

async function withManifest(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'lintel-verify-'));
  const manifestPath = join(dir, 'deployment.onyx.json');
  await writeFile(manifestPath, `${JSON.stringify({ schema: 'lintel.deployment.v1', verification: {} }, null, 2)}\n`);
  return fn(manifestPath);
}

test('verify-live passes every check when the node allows code execution', async () => {
  await withManifest(async (manifestPath) => {
    const node = await startNode({ allowCodeExecution: true });
    try {
      const { code, stdout } = await runVerify(['--rpc-url', node.url, '--manifest', manifestPath]);
      assert.equal(code, 0, stdout);
      assert.match(stdout, /\[ok  \] status/);
      assert.match(stdout, /\[ok  \] vm\/qfile/);
      assert.match(stdout, /\[ok  \] vm\/qeval/);
      assert.match(stdout, /\[ok  \] vm\/qrender/);
      assert.match(stdout, /overall: PASS/);
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      assert.equal(manifest.verification.status, 'pass');
      assert.equal(manifest.verification.checks.length, 4);
    } finally {
      await node.close();
    }
  });
});

test('verify-live reports RPC_CODE_EXEC_DISABLED as BLOCKED, not FAIL', async () => {
  await withManifest(async (manifestPath) => {
    const node = await startNode({ allowCodeExecution: false });
    try {
      const { code, stdout } = await runVerify(['--rpc-url', node.url, '--manifest', manifestPath]);
      assert.equal(code, 0, stdout);
      assert.match(stdout, /\[BLOCK\] vm\/qeval/);
      assert.match(stdout, /\[BLOCK\] vm\/qrender/);
      assert.match(stdout, /overall: BLOCKED/);
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      assert.equal(manifest.verification.status, 'blocked');
      assert.equal(
        manifest.verification.checks.find((check) => check.name === 'vm/qeval').code,
        'RPC_CODE_EXEC_DISABLED',
      );
    } finally {
      await node.close();
    }
  });
});
