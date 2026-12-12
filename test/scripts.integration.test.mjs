// Integration test for the shell scripts against a mock gnokey and a mock node.
//
//   node test/scripts.integration.test.mjs
//
// A fake `gnokey` on PATH records the arguments it receives, prints a TX HASH
// line and answers `add --recover` and `list`. The mock node serves the
// abci_query calls the manifest writer makes.
//
// The test asserts that:
//   * the mnemonic never appears in the gnokey argv, in the captured output or
//     in the manifest
//   * the temporary keybase is removed when the script exits
//   * the seed script sends every call in the plan and records the hashes
//   * the packages are deployed under the resolved deployer address, in the
//     approved order (pure, then policy, then treasury)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, readdir, writeFile, chmod, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(fileURLToPath(import.meta.url), '..', '..');
const scriptsDir = join(repoRoot, 'scripts');

const MNEMONIC =
  'source bonus chronic canvas draft south burst lottery vacant surface solve popular case indicate oppose farm nothing bullet exhibit title speed wink action roast';

const DEPLOYER = 'g1mockdeployeraddress0000000000000000000000';

test('load_env_file decodes escaped spaces without executing the env file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lintel-env-'));
  const envFile = join(dir, 'env');
  const escaped = MNEMONIC.replace(/ /g, '\\ ');
  await writeFile(envFile, `GNO_DEPLOYER_MNEMONIC=${escaped}\nSAFE_VALUE=literal\n`);
  const result = await runScript(
    [
      '-c',
      'source "$1/scripts/lib/onyx.sh"; load_env_file "$2"; printf "%s\\n" "$GNO_DEPLOYER_MNEMONIC"',
      'bash',
      repoRoot,
      envFile,
    ],
    { env: { PATH: process.env.PATH } },
  );
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout.trim(), MNEMONIC);
});

function startMockNode() {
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
          response = { jsonrpc: '2.0', id: request.id, result: { node_info: { network: 'onyx-1' } } };
        } else {
          const payload = JSON.stringify({ statutes: [], receipts: [] });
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

const FAKE_GNOKEY = `#!/usr/bin/env bash
# Mock gnokey for the Lintel script integration test.
LOG="\${FAKE_GNOKEY_LOG:-/dev/null}"
printf '%s\\n' "$*" >>"$LOG"
case "$1" in
  add)
    # read the recovery phrase from stdin the way gnokey does
    cat >/dev/null
    exit 0
    ;;
  list)
    echo "0. lintel-deployer (local) - addr: ${DEPLOYER} pub: gpub1mock"
    exit 0
    ;;
  maketx)
    # echo the mnemonic detection: real gnokey never echoes it
    echo "OK!"
    echo "GAS WANTED: 4000000"
    echo "HEIGHT:    4242"
    echo "TX HASH:    MOCKTXHASH000000000000000000000000000000000000="
    exit 0
    ;;
esac
exit 0
`;

function runScript(args, { env = {}, cwd = repoRoot } = {}) {
  return new Promise((resolvePromise) => {
    const child = spawn('bash', args, { cwd, env: { ...process.env, ...env } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('close', (code) => resolvePromise({ code, stdout, stderr }));
  });
}

async function setupFakeGnokey(dir) {
  const binDir = join(dir, 'bin');
  await mkdir(binDir, { recursive: true });
  const gnokeyPath = join(binDir, 'gnokey');
  await writeFile(gnokeyPath, FAKE_GNOKEY);
  await chmod(gnokeyPath, 0o755);
  return binDir;
}

async function setupGnoTree(dir) {
  const gnoDir = join(dir, 'gno');
  await mkdir(join(gnoDir, 'p', 'deployer', 'lintel'), { recursive: true });
  await mkdir(join(gnoDir, 'r', 'deployer', 'lintel'), { recursive: true });
  await mkdir(join(gnoDir, 'r', 'deployer', 'treasury'), { recursive: true });
  await writeFile(
    join(gnoDir, 'p', 'deployer', 'lintel', 'gnomod.toml'),
    'module = "gno.land/p/deployer/lintel"\ngno = "0.9"\n',
  );
  await writeFile(
    join(gnoDir, 'r', 'deployer', 'lintel', 'gnomod.toml'),
    'module = "gno.land/r/deployer/lintel"\ngno = "0.9"\n',
  );
  await writeFile(
    join(gnoDir, 'r', 'deployer', 'treasury', 'gnomod.toml'),
    'module = "gno.land/r/deployer/treasury"\ngno = "0.9"\n',
  );
  await writeFile(join(gnoDir, 'p', 'deployer', 'lintel', 'lintel.gno'), 'package lintel\n');
  await writeFile(join(gnoDir, 'r', 'deployer', 'lintel', 'lintel.gno'), 'package lintel\n');
  await writeFile(join(gnoDir, 'r', 'deployer', 'treasury', 'treasury.gno'), 'package treasury\n');
  return gnoDir;
}

test('deploy-onyx.sh broadcasts three packages under the deployer address', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lintel-deploy-'));
  const binDir = await setupFakeGnokey(dir);
  const gnoDir = await setupGnoTree(dir);
  const logPath = join(dir, 'gnokey.log');
  const envFile = join(dir, 'env');

  await writeFile(envFile, `GNO_DEPLOYER_MNEMONIC=${MNEMONIC}\n`);

  const result = await runScript([join(scriptsDir, 'deploy-onyx.sh'), '--dry-run'], {
    env: { PATH: `${binDir}:${process.env.PATH}`, GNO_ENV_FILE: envFile, GNO_DIR: gnoDir },
  });
  assert.equal(result.code, 0, result.stderr);
  // the dry run prints the paths the deployer address resolves to, never a
  // literal namespace
  assert.match(result.stdout + result.stderr, new RegExp(`gno\\.land/p/${DEPLOYER}/lintel`));
  assert.doesNotMatch(result.stdout + result.stderr, /gno\.land\/[pr]\/deployer\//);
  assert.doesNotMatch(result.stdout + result.stderr, new RegExp(MNEMONIC.split(' ')[0]));

  // now the live path (mock gnokey, no network)
  const live = await runScript([join(scriptsDir, 'deploy-onyx.sh')], {
    env: {
      PATH: `${binDir}:${process.env.PATH}`,
      GNO_ENV_FILE: envFile,
      GNO_DIR: gnoDir,
      FAKE_GNOKEY_LOG: logPath,
      GNO_RPC_URL: 'https://rpc.invalid.test:443',
      GNO_CHAIN_ID: 'onyx-1',
      // the balance probe is skipped: the mock node does not answer it
      LINTEL_SKIP_BALANCE_CHECK: '1',
    },
  });
  assert.equal(live.code, 0, live.stderr);

  const log = await readFile(logPath, 'utf8');
  // the mnemonic must never be an argument
  assert.doesNotMatch(log, new RegExp(MNEMONIC.split(' ').join('\\s+')));
  assert.doesNotMatch(log, /source bonus chronic/);
  // three addpkg calls (the --help probe of gnokey_supports_broadcast is not one)
  const addpkgLines = log.split('\n').filter((line) => line.includes('addpkg -pkgpath'));
  assert.equal(addpkgLines.length, 3);
  // the approved dependency order: pure, then policy, then treasury
  assert.match(addpkgLines[0], new RegExp(`-pkgpath gno\\.land/p/${DEPLOYER}/lintel`));
  assert.match(addpkgLines[1], new RegExp(`-pkgpath gno\\.land/r/${DEPLOYER}/lintel`));
  assert.match(addpkgLines[2], new RegExp(`-pkgpath gno\\.land/r/${DEPLOYER}/treasury`));
  // no literal namespace is ever broadcast
  assert.doesNotMatch(log, /gno\.land\/[pr]\/deployer\//);
  // the approved gas and deposit values are used
  assert.match(log, /-gas-fee 100000ugnot/);
  assert.match(log, /-gas-wanted 70000000/);
  assert.match(log, /-max-deposit 1000000ugnot/);
  // the keybase path may appear in argv (it is not a secret) but the directory
  // must be gone once the script exits
  const keybasePaths = [...log.matchAll(/--home (\S+)/g)].map((match) => match[1]);
  assert.ok(keybasePaths.length > 0);
  for (const keybasePath of keybasePaths) {
    await assert.rejects(() => readFile(join(keybasePath, 'keys')), { code: 'ENOENT' });
  }
  const tmpEntries = await readdir(tmpdir());
  const leftovers = tmpEntries.filter((entry) => entry.startsWith('lintel-onyx-keybase'));
  assert.deepEqual(leftovers, []);
});

test('seed-onyx.sh sends every planned call and records the hashes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lintel-seed-'));
  const binDir = await setupFakeGnokey(dir);
  const logPath = join(dir, 'gnokey.log');
  const envFile = join(dir, 'env');
  const manifestPath = join(dir, 'deployment.onyx.json');
  const seedPath = join(dir, 'statutes.seed.json');

  await writeFile(envFile, `GNO_DEPLOYER_MNEMONIC=${MNEMONIC}\n`);
  await writeFile(
    seedPath,
    JSON.stringify({
      calls: [
        { label: 'statute:a', kind: 'statute', pkgpath: '{POLICY_PKG}', func: 'RegisterClause', args: ['a'] },
        { label: 'statute:b', kind: 'statute', pkgpath: '{POLICY_PKG}', func: 'RegisterClause', args: ['b'] },
        { label: 'statute:c', kind: 'statute', pkgpath: '{POLICY_PKG}', func: 'RegisterClause', args: ['c'] },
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

  const node = await startMockNode();
  try {
    const result = await runScript([join(scriptsDir, 'seed-onyx.sh')], {
      env: {
        PATH: `${binDir}:${process.env.PATH}`,
        GNO_ENV_FILE: envFile,
        FAKE_GNOKEY_LOG: logPath,
        LINTEL_SEED_PLAN: seedPath,
        GNO_RPC_URL: node.url,
        GNO_CHAIN_ID: 'onyx-1',
        LINTEL_MANIFEST: manifestPath,
      },
    });
    assert.equal(result.code, 0, result.stderr);

    const log = await readFile(logPath, 'utf8');
    assert.doesNotMatch(log, /source bonus chronic/);
    const callLines = log.split('\n').filter((line) => line.includes('maketx call'));
    assert.equal(callLines.length, 5);
    assert.ok(callLines.some((line) => line.includes('RegisterClause')));
    assert.ok(callLines.some((line) => line.includes('CheckAndRecord')));
    // every call goes to the resolved policy realm, never a literal namespace
    for (const line of callLines) {
      assert.match(line, new RegExp(`-pkgpath gno\\.land/r/${DEPLOYER}/lintel`));
    }
    assert.doesNotMatch(log, /gno\.land\/[pr]\/deployer\//);

    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    assert.equal(manifest.seed.statutes.length, 3);
    assert.ok(manifest.seed.receipts.allowed.txHash);
    assert.ok(manifest.seed.receipts.halted.txHash);
    assert.equal(manifest.deployerAddress, DEPLOYER);
    assert.equal(manifest.packages.policy.pkgPath, `gno.land/r/${DEPLOYER}/lintel`);
    assert.equal(manifest.packages.treasury.pkgPath, `gno.land/r/${DEPLOYER}/treasury`);
    assert.equal(manifest.packages.pure.pkgPath, `gno.land/p/${DEPLOYER}/lintel`);
    assert.doesNotMatch(JSON.stringify(manifest), /source bonus chronic/);
  } finally {
    await node.close();
  }
});
