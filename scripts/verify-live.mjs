#!/usr/bin/env node
// Live verification of the Lintel deployment on the Onyx testnet.
//
// The verifier is strict: every check must pass for the run to be a PASS, and
// the process exits non-zero unless the overall result is PASS.
//
// Checks, in order:
//   1. status              - the node answers and reports the onyx-1 network
//   2. <pkg>/vm/qfile      - each deployed package exposes its source files
//   3. <pkg>/vm/qfuncs     - each deployed package exposes its public functions
//   4. <pkg>/vm/qeval      - each deployed package answers a read-only query
//   5. <pkg>/vm/qrender    - each realm renders its page
//   6. statute/§01/§02/§03 - the policy realm holds the three statute sections
//   7. receipts/ALLOWED    - the ledger holds an allowed receipt
//   8. receipts/HALTED     - the ledger holds a halted receipt
//
// The committed deployment manifest (data/deployment.onyx.json) is read for
// the package paths but never written to: the verification results go to
// data/deployment.onyx.verify.json, so a verification run can never claim a
// deployment that did not happen.
//
// A node with rpc.allow_code_execution = false refuses the queries that run
// code (vm/qeval, vm/qrender). That is a node policy, not a broken deployment,
// so it is reported explicitly with the code RPC_CODE_EXEC_DISABLED and the
// run is marked BLOCKED rather than FAILED. BLOCKED is not PASS, so the
// process still exits non-zero.
//
// Usage:
//   node scripts/verify-live.mjs [--rpc-url URL] [--rpc-urls LIST]
//                                 [--chain-id ID] [--manifest PATH]
//                                 [--report PATH] [--pure-path PATH]
//                                 [--policy-path PATH] [--treasury-path PATH]
//                                 [--json] [--timeout-ms N]
//
// Environment: GNO_RPC_URL, GNO_RPC_URLS, GNO_CHAIN_ID (defaults match
// .env.example), DEPLOYER_ADDRESS.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RpcError,
  RPC_CODE_EXEC_DISABLED,
  DEFAULT_RPC_URLS,
  DEFAULT_CHAIN_ID,
  connectRpc,
} from './lib/onyx-rpc.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');

const DEFAULTS = {
  rpcUrls: [],
  chainId: DEFAULT_CHAIN_ID,
  manifestPath: process.env.LINTEL_MANIFEST || join(repoRoot, 'data', 'deployment.onyx.json'),
  reportPath: process.env.LINTEL_VERIFY_REPORT || join(repoRoot, 'data', 'deployment.onyx.verify.json'),
  timeoutMs: 20000,
  paths: { pure: null, policy: null, treasury: null },
};

// The package paths are never hardcoded: they come from the operator, from
// the deployment manifest (the paths that were actually deployed) or from the
// deployer address. A deployment that cannot be located is a failure, not a
// reason to probe some other namespace.

// A read-only expression per package, plus the exported names the package must
// expose. The pure package has no realm state, so its probe reads a package
// constant; the realms expose JSON getters.
const PACKAGE_EXPECTATIONS = {
  pure: {
    requiredFuncs: ['EvaluateAll', 'Assert', 'FormatAuditRow'],
    qeval: { exprs: ['HaltPrefix'], json: false },
    render: false,
  },
  policy: {
    requiredFuncs: ['RegisterClause', 'CheckAndRecord', 'CheckAndRecordResult', 'SimulateCheck', 'SimulateCheckWithSpent', 'SimulateCandidateClause', 'GetStatuteJSON', 'GetReceiptsJSON', 'Render'],
    qeval: { exprs: ['GetStatuteJSON()', 'GetReceiptsJSON()', 'GetStatsJSON()'], json: true },
    render: true,
  },
  treasury: {
    requiredFuncs: ['Deposit', 'AgentPayout', 'AgentRebalance', 'AgentUpdateConfig', 'DryRunAction', 'Total', 'Render'],
    qeval: { exprs: ['PolicyRealmPath'], json: false },
    render: true,
  },
};

const STATUTE_SECTIONS = ['01', '02', '03'];

function parseArgs(argv) {
  const opts = { ...DEFAULTS, json: false };
  opts.paths = { ...DEFAULTS.paths };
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
        opts.rpcUrls = [next()];
        break;
      case '--rpc-urls':
        opts.rpcUrls = next()
          .split(/[\s,]+/)
          .map((entry) => entry.trim())
          .filter(Boolean);
        break;
      case '--chain-id':
        opts.chainId = next();
        break;
      case '--manifest':
        opts.manifestPath = resolve(next());
        break;
      case '--report':
      case '--out':
        opts.reportPath = resolve(next());
        break;
      case '--pure-path':
        opts.paths.pure = next();
        break;
      case '--policy-path':
        opts.paths.policy = next();
        break;
      case '--treasury-path':
        opts.paths.treasury = next();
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
          'usage: node scripts/verify-live.mjs [--rpc-url URL] [--rpc-urls LIST] [--chain-id ID] [--manifest PATH] [--report PATH] [--pure-path PATH] [--policy-path PATH] [--treasury-path PATH] [--timeout-ms N] [--json]',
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
  if (opts.chainId !== DEFAULT_CHAIN_ID) {
    throw new Error(`unsupported chain id "${opts.chainId}": only ${DEFAULT_CHAIN_ID} is supported`);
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

/**
 * The package paths to verify: operator > manifest > deployer address.
 *
 * There is no hardcoded fallback: a namespace that cannot be resolved is an
 * error, because verifying a path nobody deployed proves nothing.
 */
async function resolvePackagePaths(opts) {
  let manifest = {};
  try {
    manifest = JSON.parse(await readFile(opts.manifestPath, 'utf8'));
  } catch {
    manifest = {};
  }

  const deployer = manifest.deployerAddress || process.env.DEPLOYER_ADDRESS || '';
  const derived = deployer
    ? {
        pure: `gno.land/p/${deployer}/lintel`,
        policy: `gno.land/r/${deployer}/lintel`,
        treasury: `gno.land/r/${deployer}/treasury`,
      }
    : null;

  const paths = {};
  for (const key of ['pure', 'policy', 'treasury']) {
    const fromManifest = manifest.packages?.[key]?.pkgPath;
    paths[key] = opts.paths[key] || fromManifest || derived?.[key] || null;
  }
  return { paths, manifest, deployer };
}

function isNoRenderError(message) {
  return /render not declared|no render function/i.test(String(message || ''));
}

async function checkPackage(rpc, key, pkgPath) {
  const expectation = PACKAGE_EXPECTATIONS[key];

  // 1. vm/qfile: the package exposes its source files.
  try {
    const files = await rpc.qfile(pkgPath);
    if (!files || !files.trim()) {
      record(`${key}/vm/qfile`, 'FAIL', `package "${pkgPath}" returned no source files`, { pkgPath });
    } else {
      record(`${key}/vm/qfile`, 'PASS', `package "${pkgPath}" exposes its source files`, {
        pkgPath,
        outputPreview: files.slice(0, 200),
      });
    }
  } catch (err) {
    const info = describeError(err);
    record(`${key}/vm/qfile`, 'FAIL', info.message, { pkgPath, code: info.code });
  }

  // 2. vm/qfuncs: the package exposes its public functions.
  try {
    const { names } = await rpc.qfuncs(pkgPath);
    const missing = expectation.requiredFuncs.filter((name) => !names.includes(name));
    if (!names.length) {
      record(`${key}/vm/qfuncs`, 'FAIL', `package "${pkgPath}" exposed no exported functions`, {
        pkgPath,
        names,
      });
    } else if (missing.length) {
      record(
        `${key}/vm/qfuncs`,
        'FAIL',
        `package "${pkgPath}" is missing exported functions: ${missing.join(', ')}`,
        { pkgPath, names, missing },
      );
    } else {
      record(
        `${key}/vm/qfuncs`,
        'PASS',
        `package "${pkgPath}" exposes ${names.length} exported functions`,
        { pkgPath, names },
      );
    }
  } catch (err) {
    const info = describeError(err);
    record(`${key}/vm/qfuncs`, 'FAIL', info.message, { pkgPath, code: info.code });
  }

  // 3. vm/qeval: the package answers a read-only query.
  const exprs = expectation.qeval.exprs;
  try {
    const values = [];
    for (const expr of exprs) {
      values.push(await rpc.qeval(pkgPath, expr));
    }
    const bad = values.filter((value) => {
      if (typeof value !== 'string' || !value.trim()) return true;
      if (!expectation.qeval.json) return false;
      try {
        JSON.parse(value);
        return false;
      } catch {
        return true;
      }
    });
    if (bad.length) {
      record(
        `${key}/vm/qeval`,
        'FAIL',
        `package "${pkgPath}" answered ${exprs.join(', ')} with an unexpected value`,
        { pkgPath, exprs, outputPreview: values[0]?.slice(0, 200) },
      );
    } else {
      record(
        `${key}/vm/qeval`,
        'PASS',
        `package "${pkgPath}" answered ${exprs.join(', ')}`,
        { pkgPath, exprs, outputPreview: values[0]?.slice(0, 200) },
      );
    }
  } catch (err) {
    const info = describeError(err);
    const status = info.code === RPC_CODE_EXEC_DISABLED ? 'BLOCKED' : 'FAIL';
    record(`${key}/vm/qeval`, status, `${info.message} (node policy: rpc.allow_code_execution = false)`, {
      pkgPath,
      code: info.code,
    });
  }

  // 4. vm/qrender: a realm renders its page. A pure package declares no
  // Render function, so the node answering "Render not declared" is the
  // expected answer for it, not a failure.
  try {
    const rendered = await rpc.qrender(pkgPath, '');
    if (!rendered || !rendered.trim()) {
      record(`${key}/vm/qrender`, 'FAIL', `package "${pkgPath}" rendered an empty page`, { pkgPath });
    } else {
      record(`${key}/vm/qrender`, 'PASS', `package "${pkgPath}" rendered its page`, {
        pkgPath,
        outputPreview: rendered.slice(0, 200),
      });
    }
  } catch (err) {
    const info = describeError(err);
    if (!expectation.render && isNoRenderError(info.message)) {
      record(`${key}/vm/qrender`, 'PASS', `package "${pkgPath}" declares no Render function`, {
        pkgPath,
        code: info.code,
      });
    } else if (info.code === RPC_CODE_EXEC_DISABLED) {
      record(`${key}/vm/qrender`, 'BLOCKED', `${info.message} (node policy: rpc.allow_code_execution = false)`, {
        pkgPath,
        code: info.code,
      });
    } else {
      record(`${key}/vm/qrender`, 'FAIL', info.message, { pkgPath, code: info.code });
    }
  }
}

/** The statute must carry the three sections, §01, §02 and §03. */
function checkStatute(statuteJson) {
  const name = 'statute/§01/§02/§03';
  let parsed;
  try {
    parsed = JSON.parse(statuteJson);
  } catch {
    record(name, 'FAIL', 'the statute is not a JSON document');
    return;
  }
  const clauses = Array.isArray(parsed?.clauses) ? parsed.clauses : [];
  if (!clauses.length) {
    record(name, 'FAIL', 'the statute holds no clause');
    return;
  }
  const ids = clauses.map((clause) => String(clause?.id ?? ''));
  const missing = STATUTE_SECTIONS.filter(
    (section) => !ids.some((id) => new RegExp(`^(?:§)?${section}(?:\\b|-|$)`).test(id)),
  );
  if (missing.length) {
    record(name, 'FAIL', `the statute is missing section(s): ${missing.map((s) => `§${s}`).join(', ')}`, {
      clauseIds: ids,
      missing,
    });
    return;
  }
  record(name, 'PASS', `the statute holds §${STATUTE_SECTIONS.join(', §')}`, { clauseIds: ids });
}

/** The ledger must hold one allowed receipt and one halted receipt. */
function checkReceipts(receiptsJson) {
  let parsed;
  try {
    parsed = JSON.parse(receiptsJson);
  } catch {
    record('receipts/ALLOWED', 'FAIL', 'the receipt ledger is not a JSON document');
    record('receipts/HALTED', 'FAIL', 'the receipt ledger is not a JSON document');
    return;
  }
  const receipts = Array.isArray(parsed?.receipts) ? parsed.receipts : [];
  const verdicts = receipts.map((receipt) => String(receipt?.verdict ?? '').toUpperCase());
  const allowed = verdicts.filter((verdict) => verdict === 'ALLOWED');
  const halted = verdicts.filter((verdict) => verdict === 'HALTED');
  if (allowed.length) {
    record('receipts/ALLOWED', 'PASS', `the ledger holds ${allowed.length} allowed receipt(s)`, {
      count: allowed.length,
    });
  } else {
    record('receipts/ALLOWED', 'FAIL', 'the ledger holds no ALLOWED receipt', { count: 0 });
  }
  if (halted.length) {
    record('receipts/HALTED', 'PASS', `the ledger holds ${halted.length} halted receipt(s)`, {
      count: halted.length,
    });
  } else {
    record('receipts/HALTED', 'FAIL', 'the ledger holds no HALTED receipt', { count: 0 });
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { paths, manifest, deployer } = await resolvePackagePaths(opts);

  const rpcUrls = opts.rpcUrls.length ? opts.rpcUrls : [...DEFAULT_RPC_URLS];
  console.log(`rpc:     ${rpcUrls.join(', ')}`);
  console.log(`chain:   ${opts.chainId}`);
  console.log(`deployer: ${deployer || '(unknown - the deployment manifest names no deployer)'}`);
  console.log(`package: ${paths.policy || '(unknown - no policy package path)'}`);
  for (const key of ['pure', 'policy', 'treasury']) {
    console.log(`${key}: ${paths[key] || '(unknown - no package path)'}`);
  }
  console.log(`manifest: ${opts.manifestPath} (read only)`);
  console.log(`report:   ${opts.reportPath}`);

  // 1. status: the node must answer and must be the Onyx network.
  let rpc = null;
  try {
    // The official Onyx endpoint is tried first, the BonyNode alternative
    // second; the chain id is always onyx-1.
    rpc = await connectRpc({ rpcUrls, chainId: opts.chainId, timeoutMs: opts.timeoutMs });
    const status = await rpc.status();
    const network = status?.node_info?.network || status?.nodeInfo?.network || null;
    const height = status?.sync_info?.latest_block_height || status?.syncInfo?.latest_block_height || null;
    if (network && network !== opts.chainId) {
      record('status', 'FAIL', `node reports network "${network}", expected "${opts.chainId}"`, {
        network,
        height,
        rpcUrl: rpc.rpcUrl,
      });
    } else {
      record('status', 'PASS', `node is live (network=${network || 'unknown'}, height=${height ?? 'unknown'})`, {
        network,
        height,
        rpcUrl: rpc.rpcUrl,
      });
    }
  } catch (err) {
    const info = describeError(err);
    record('status', 'FAIL', info.message, { code: info.code });
  }

  if (rpc) {
    for (const key of ['pure', 'policy', 'treasury']) {
      if (!paths[key]) {
        for (const kind of ['vm/qfile', 'vm/qfuncs', 'vm/qeval', 'vm/qrender']) {
          record(`${key}/${kind}`, 'FAIL', 'no package path is known for this deployment');
        }
        continue;
      }
      await checkPackage(rpc, key, paths[key]);
    }

    // 5. the statute and the receipt ledger of the policy realm.
    try {
      const statute = await rpc.qeval(paths.policy, 'GetStatuteJSON()');
      checkStatute(statute);
    } catch (err) {
      const info = describeError(err);
      const status = info.code === RPC_CODE_EXEC_DISABLED ? 'BLOCKED' : 'FAIL';
      record('statute/§01/§02/§03', status, info.message, { code: info.code });
    }
    try {
      const receipts = await rpc.qeval(paths.policy, 'GetReceiptsJSON()');
      checkReceipts(receipts);
    } catch (err) {
      const info = describeError(err);
      const status = info.code === RPC_CODE_EXEC_DISABLED ? 'BLOCKED' : 'FAIL';
      record('receipts/ALLOWED', status, info.message, { code: info.code });
      record('receipts/HALTED', status, info.message, { code: info.code });
    }
  } else {
    for (const key of ['pure', 'policy', 'treasury']) {
      for (const kind of ['vm/qfile', 'vm/qfuncs', 'vm/qeval', 'vm/qrender']) {
        record(`${key}/${kind}`, 'FAIL', 'skipped: no RPC endpoint answered');
      }
    }
    record('statute/§01/§02/§03', 'FAIL', 'skipped: no RPC endpoint answered');
    record('receipts/ALLOWED', 'FAIL', 'skipped: no RPC endpoint answered');
    record('receipts/HALTED', 'FAIL', 'skipped: no RPC endpoint answered');
  }

  const overall = failed ? 'FAIL' : blocked ? 'BLOCKED' : 'PASS';
  console.log(`overall: ${overall}`);

  const report = {
    schema: 'lintel.verification.v1',
    overall,
    verifiedAt: new Date().toISOString(),
    chainId: opts.chainId,
    rpcUrls,
    rpcUrl: rpc?.rpcUrl || null,
    deployerAddress: deployer || null,
    manifest: {
      path: opts.manifestPath,
      status: manifest?.status ?? null,
      schema: manifest?.schema ?? null,
    },
    packages: paths,
    checks: results.map(({ name, status, detail, code, pkgPath }) => ({
      name,
      status,
      detail,
      ...(pkgPath ? { pkgPath } : {}),
      ...(code ? { code } : {}),
    })),
  };

  await mkdir(dirname(opts.reportPath), { recursive: true });
  await writeFile(opts.reportPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`report written: ${opts.reportPath}`);
  console.log(`manifest untouched: ${opts.manifestPath}`);

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  }

  // Only a PASS is a successful verification run.
  process.exit(overall === 'PASS' ? 0 : 1);
}

main().catch((err) => {
  console.error(`verify-live failed: ${err && err.message ? err.message : err}`);
  process.exit(2);
});
