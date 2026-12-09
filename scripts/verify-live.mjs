#!/usr/bin/env node
// Live verification of the Lintel deployment on the Onyx testnet.
//
// Checks, in order:
//   1. status        - the node answers and reports the expected network
//   2. vm/qfile      - the deployed package exposes its source files
//   3. vm/qeval      - the policy realm answers a read-only query
//   4. vm/qrender    - the policy realm renders its page
//
// A node with rpc.allow_code_execution = false refuses the queries that run
// code (vm/qeval, vm/qrender). That is a node policy, not a broken deployment,
// so it is reported explicitly with the code RPC_CODE_EXEC_DISABLED and the
// run is marked BLOCKED rather than FAILED.
//
// Usage:
//   node scripts/verify-live.mjs [--rpc-url URL] [--chain-id ID] [--pkg-path PATH]
//                                 [--json] [--timeout-ms N]
//
// Environment: GNO_RPC_URL, GNO_CHAIN_ID (defaults match .env.example).

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OnyxRpc, RpcError, RPC_CODE_EXEC_DISABLED } from './lib/onyx-rpc.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');

const DEFAULTS = {
  rpcUrl: process.env.GNO_RPC_URL || 'https://rpc.onyx.testnets.gno.land:443',
  chainId: process.env.GNO_CHAIN_ID || 'onyx-1',
  pkgPath: process.env.LINTEL_POLICY_PKG_PATH || 'gno.land/r/deployer/lintel',
  manifestPath: process.env.LINTEL_MANIFEST || join(repoRoot, 'data', 'deployment.onyx.json'),
  timeoutMs: 20000,
};

function parseArgs(argv) {
  const opts = { ...DEFAULTS, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (value === undefined) {
        throw new Error(`missing value for ${arg}`);
      }
      i += 1;
      return value;
    };
    switch (arg) {
      case '--rpc-url':
        opts.rpcUrl = next();
        break;
      case '--chain-id':
        opts.chainId = next();
        break;
      case '--pkg-path':
        opts.pkgPath = next();
        break;
      case '--manifest':
        opts.manifestPath = resolve(next());
        break;
      case '--timeout-ms':
        opts.timeoutMs = Number(next());
        break;
      case '--json':
        opts.json = true;
        break;
      case '-h':
      case '--help':
        console.log(
          'usage: node scripts/verify-live.mjs [--rpc-url URL] [--chain-id ID] [--pkg-path PATH] [--manifest PATH] [--timeout-ms N] [--json]',
        );
        process.exit(0);
        break;
      default:
        throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (!Number.isFinite(opts.timeoutMs) || opts.timeoutMs <= 0) {
    throw new Error('--timeout-ms must be a positive number');
  }
  return opts;
}

const results = [];
let blocked = false;
let failed = false;

function record(name, status, detail, extra = {}) {
  results.push({ name, status, detail, ...extra });
  if (status === 'FAIL') failed = true;
  if (status === 'BLOCKED') blocked = true;
  const tag = status === 'PASS' ? 'ok  ' : status === 'BLOCKED' ? 'BLOCK' : 'FAIL';
  console.log(`[${tag}] ${name}: ${detail}`);
}

function describeError(err) {
  if (err instanceof RpcError) {
    return { code: err.code, message: err.message, details: err.details };
  }
  return { code: 'UNEXPECTED_ERROR', message: err && err.message ? err.message : String(err) };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const rpc = new OnyxRpc({ rpcUrl: opts.rpcUrl, chainId: opts.chainId, timeoutMs: opts.timeoutMs });

  console.log(`rpc:     ${opts.rpcUrl}`);
  console.log(`chain:   ${opts.chainId}`);
  console.log(`package: ${opts.pkgPath}`);

  // 1. status
  try {
    const status = await rpc.status();
    const network = status?.node_info?.network || status?.nodeInfo?.network || null;
    const height = status?.sync_info?.latest_block_height || status?.syncInfo?.latest_block_height || null;
    if (network && opts.chainId && network !== opts.chainId) {
      record('status', 'FAIL', `node reports network "${network}", expected "${opts.chainId}"`, {
        network,
        height,
      });
    } else {
      record('status', 'PASS', `node is live (network=${network || 'unknown'}, height=${height ?? 'unknown'})`, {
        network,
        height,
      });
    }
  } catch (err) {
    const info = describeError(err);
    record('status', 'FAIL', info.message, { code: info.code });
  }

  // 2. vm/qfile
  try {
    const files = await rpc.qfile(opts.pkgPath);
    const hasSource = /\.(gno|gnomod\.toml)/i.test(files) && files.trim().length > 0;
    if (!hasSource) {
      record('vm/qfile', 'FAIL', `package "${opts.pkgPath}" did not return source files`, {
        outputPreview: files.slice(0, 300),
      });
    } else {
      record('vm/qfile', 'PASS', `package "${opts.pkgPath}" exposes its source files`, {
        outputPreview: files.slice(0, 300),
      });
    }
  } catch (err) {
    const info = describeError(err);
    if (info.code === RPC_CODE_EXEC_DISABLED) {
      record('vm/qfile', 'BLOCKED', `${info.message} (the package itself is not the blocker)`, {
        code: info.code,
      });
    } else {
      record('vm/qfile', 'FAIL', info.message, { code: info.code });
    }
  }

  // 3. vm/qeval
  try {
    const value = await rpc.qeval(opts.pkgPath, 'GetStatsJSON()');
    record('vm/qeval', 'PASS', 'policy realm answered GetStatsJSON()', {
      outputPreview: value.slice(0, 300),
    });
  } catch (err) {
    const info = describeError(err);
    if (info.code === RPC_CODE_EXEC_DISABLED) {
      blocked = true;
      record('vm/qeval', 'BLOCKED', `${info.message} (node policy: rpc.allow_code_execution = false)`, {
        code: info.code,
      });
    } else {
      record('vm/qeval', 'FAIL', info.message, { code: info.code });
    }
  }

  // 4. vm/qrender
  try {
    const rendered = await rpc.qrender(opts.pkgPath, '');
    record('vm/qrender', 'PASS', 'policy realm rendered its page', {
      outputPreview: rendered.slice(0, 300),
    });
  } catch (err) {
    const info = describeError(err);
    if (info.code === RPC_CODE_EXEC_DISABLED) {
      blocked = true;
      record('vm/qrender', 'BLOCKED', `${info.message} (node policy: rpc.allow_code_execution = false)`, {
        code: info.code,
      });
    } else {
      record('vm/qrender', 'FAIL', info.message, { code: info.code });
    }
  }

  const overall = failed ? 'FAIL' : blocked ? 'BLOCKED' : 'PASS';
  console.log(`overall: ${overall}`);

  if (opts.json) {
    console.log(JSON.stringify({ overall, rpcUrl: opts.rpcUrl, chainId: opts.chainId, results }, null, 2));
  }

  // Reflect the outcome in the committed manifest when it exists.
  try {
    const raw = await readFile(opts.manifestPath, 'utf8');
    const manifest = JSON.parse(raw);
    manifest.verification = {
      status: overall.toLowerCase(),
      verifiedAt: new Date().toISOString(),
      checks: results.map(({ name, status, detail, code }) => ({
        name,
        status,
        detail,
        ...(code ? { code } : {}),
      })),
    };
    await writeFile(opts.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`manifest updated: ${opts.manifestPath}`);
  } catch (err) {
    console.log(`manifest not updated (${err.code || err.message})`);
  }

  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(`verify-live failed: ${err && err.message ? err.message : err}`);
  process.exit(2);
});
