// Reads the live state of the policy realm and writes data/deployment.onyx.json.
//
// Called by scripts/seed-onyx.sh after the seed transactions are broadcast, and
// by scripts/deploy-onyx.sh (through the --record-deployment mode) right after
// the three packages are broadcast. A node with rpc.allow_code_execution = false
// cannot answer vm/qeval, so the manifest is still written (with the seed
// transaction hashes and the verbatim queries) and the verification results are
// recorded in a separate report file.
//
// Every value in the manifest is something that was actually observed:
// the deployer address is the one the funded key resolved to, the package
// paths are derived from that address, and the transaction hashes, heights and
// timestamps come from the broadcast receipts. Nothing is invented. Until a
// deployment has actually happened the manifest says so: status "not-deployed"
// and no transaction hashes.

import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OnyxRpc, RpcError, RPC_CODE_EXEC_DISABLED, DEFAULT_RPC_URLS, DEFAULT_CHAIN_ID } from './onyx-rpc.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');

export const MANIFEST_SCHEMA = 'lintel.deployment.v2';

/** The status values a deployment manifest can carry. */
export const MANIFEST_STATUS = {
  NOT_DEPLOYED: 'not-deployed',
  PENDING_APPROVAL: 'pending-approval',
  DEPLOYED: 'deployed',
};

/** The three package slots of a deployment that did not happen yet. */
export function emptyPackages() {
  const empty = () => ({
    pkgPath: null,
    txHash: null,
    txHeight: null,
    deployedAt: null,
    sourceHash: null,
  });
  return { pure: empty(), policy: empty(), treasury: empty() };
}

/**
 * The on-chain package paths of one deployment.
 *
 * The namespaces are the deployer address: a pure package lives under
 * gno.land/p/<deployer>/lintel and the two realms under
 * gno.land/r/<deployer>/lintel and gno.land/r/<deployer>/treasury.
 */
export function packagePathsFor(deployerAddress) {
  if (!deployerAddress) return null;
  return {
    pure: `gno.land/p/${deployerAddress}/lintel`,
    policy: `gno.land/r/${deployerAddress}/lintel`,
    treasury: `gno.land/r/${deployerAddress}/treasury`,
  };
}

/** The ordered RPC endpoint list, official first and BonyNode second. */
export function rpcUrlList(explicit) {
  if (explicit) {
    const list = String(explicit)
      .split(/[\s,]+/)
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (list.length) return list;
  }
  return [...DEFAULT_RPC_URLS];
}

/**
 * The values the placeholders in the seed plan resolve to.
 *
 * The seed plan carries {POLICY_PKG}, {TREASURY_PKG}, {PURE_PKG} and
 * {AGENT_ADDR} instead of literal paths: they are resolved from the funded
 * deployer account, so no namespace is hardcoded in the repository.
 */
export function placeholderValues(env = process.env) {
  const deployerAddress = env.DEPLOYER_ADDRESS || env.GNO_DEPLOYER_ADDRESS || '';
  const paths = packagePathsFor(deployerAddress) || { pure: '', policy: '', treasury: '' };
  return {
    DEPLOYER_ADDR: deployerAddress,
    AGENT_ADDR: deployerAddress,
    PURE_PKG: paths.pure,
    POLICY_PKG: paths.policy,
    TREASURY_PKG: paths.treasury,
    // The statute key of the seeded agent: the target realm and the agent
    // address, joined by a slash. It identifies the statute in ToggleClause,
    // TripCircuitBreaker and ResetCircuitBreaker.
    STATUTE_KEY: paths.treasury && deployerAddress ? `${paths.treasury}/${deployerAddress}` : '',
  };
}

/** Replace every {PLACEHOLDER} in a string with its resolved value. */
export function resolvePlaceholders(text, values) {
  return String(text).replace(/\{([A-Z_]+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(values, name) ? values[name] : match,
  );
}

/** Read the seed plan and resolve every placeholder in it. */
export async function loadSeedPlan(path, env = process.env) {
  const raw = await readFile(path, 'utf8');
  const plan = JSON.parse(raw);
  const values = placeholderValues(env);
  const resolve = (value) =>
    typeof value === 'string' ? resolvePlaceholders(value, values) : value;

  return {
    ...plan,
    calls: (plan.calls || []).map((call) => ({
      ...call,
      pkgpath: resolve(call.pkgpath),
      args: (call.args || []).map(resolve),
    })),
    queries: (plan.queries || []).map((query) => ({
      ...query,
      pkgpath: resolve(query.pkgpath),
      expr: resolve(query.expr),
    })),
  };
}

/**
 * Normalize one transaction record.
 *
 * A record is either a string ("<tx hash> <height> <timestamp>") or an object
 * with txHash, txHeight and timestamp. Missing parts stay null; nothing is
 * invented.
 */
function normalizeTxRecord(value) {
  if (!value) return { txHash: null, txHeight: null, timestamp: null };
  if (typeof value === 'string') {
    const [txHash, txHeight, timestamp] = value.trim().split(/\s+/);
    return { txHash: txHash || null, txHeight: txHeight || null, timestamp: timestamp || null };
  }
  return {
    txHash: value.txHash ?? value.hash ?? null,
    txHeight: value.txHeight ?? value.height ?? null,
    timestamp: value.timestamp ?? null,
  };
}

function normalizeTxRecords(records) {
  const out = {};
  for (const [key, value] of Object.entries(records || {})) {
    if (!value) continue;
    out[key] = normalizeTxRecord(value);
  }
  return out;
}

function emptyPackage() {
  return { pkgPath: null, txHash: null, txHeight: null, deployedAt: null, sourceHash: null };
}

/**
 * The sha256 hash of the source files of a package.
 *
 * The hash covers the file names and the file contents of the package, so a
 * change of any source file changes the hash.
 */
export async function sourceHashFor(dir) {
  if (!dir) return null;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const files = entries
    .filter(
      (entry) =>
        entry.isFile() && (entry.name.endsWith('.gno') || entry.name === 'gnomod.toml'),
    )
    .map((entry) => entry.name)
    .sort();
  if (!files.length) return null;
  const hash = createHash('sha256');
  for (const name of files) {
    hash.update(name);
    hash.update('\0');
    hash.update(await readFile(join(dir, name)));
    hash.update('\0');
  }
  return `sha256:${hash.digest('hex')}`;
}

/** The source directories of the three packages, found by their module path. */
export async function findPackageDirs(gnoRoot = join(repoRoot, 'gno')) {
  const patterns = {
    pure: /^gno\.land\/p\/[^/]+\/lintel$/,
    policy: /^gno\.land\/r\/[^/]+\/lintel$/,
    treasury: /^gno\.land\/r\/[^/]+\/treasury$/,
  };
  const found = {};
  const walk = async (dir) => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const child = join(dir, entry.name);
      try {
        const mod = await readFile(join(child, 'gnomod.toml'), 'utf8');
        const match = mod.match(/^\s*module\s*=\s*"([^"]+)"/m);
        if (match) {
          for (const [key, pattern] of Object.entries(patterns)) {
            if (pattern.test(match[1]) && !found[key]) found[key] = child;
          }
        }
      } catch {
        /* not a package directory */
      }
      await walk(child);
    }
  };
  await walk(gnoRoot);
  return found;
}

/**
 * The source hash of every package, taken from the local source tree.
 *
 * Used when the caller does not hand the hashes over explicitly, so a manifest
 * always records the source it was built from.
 */
export async function sourceHashesFor(gnoRoot = join(repoRoot, 'gno')) {
  const dirs = await findPackageDirs(gnoRoot);
  const out = {};
  for (const key of ['pure', 'policy', 'treasury']) {
    out[key] = await sourceHashFor(dirs[key]);
  }
  return out;
}

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return {};
  }
}

/**
 * Record the deployment of the three packages: the deployer address, the
 * derived package paths and the transaction hash, height and timestamp of each
 * broadcast. Run by scripts/deploy-onyx.sh right after the broadcasts.
 *
 * The status is "deployed" only when every package carries a transaction
 * hash; otherwise the manifest stays "not-deployed".
 */
export async function recordDeployment({
  manifestPath = join(repoRoot, 'data', 'deployment.onyx.json'),
  deployerAddress = process.env.DEPLOYER_ADDRESS || null,
  rpcUrl = process.env.GNO_RPC_URL || DEFAULT_RPC_URLS[0],
  rpcUrls = rpcUrlList(process.env.GNO_RPC_URLS),
  chainId = process.env.GNO_CHAIN_ID || DEFAULT_CHAIN_ID,
  packages = {},
  sourceHashes = {},
  deployedAt = new Date().toISOString(),
} = {}) {
  const manifest = await readJson(manifestPath);

  manifest.schema = MANIFEST_SCHEMA;
  manifest.network = manifest.network || 'onyx-testnet';
  manifest.chainId = chainId;
  manifest.rpcUrl = rpcUrl;
  manifest.rpcUrls = rpcUrls;
  manifest.gnowebUrl = manifest.gnowebUrl || 'https://onyx.testnets.gno.land';
  manifest.deployerAddress = deployerAddress || null;
  manifest.deployedAt = deployedAt || null;

  const pkgMap = packagePathsFor(deployerAddress);
  const records = normalizeTxRecords(packages);
  // The source hash of every package: the caller's value when it has one,
  // the hash of the local source tree otherwise. An empty value is no value.
  const givenSourceHashes = Object.fromEntries(
    Object.entries(sourceHashes || {}).filter(([, value]) => Boolean(value)),
  );
  const computedSourceHashes = Object.keys(givenSourceHashes).length
    ? givenSourceHashes
    : await sourceHashesFor();
  manifest.packages = manifest.packages || {};
  let complete = true;
  for (const key of ['pure', 'policy', 'treasury']) {
    const previous = manifest.packages[key] || {};
    const record = records[key];
    if (!record?.txHash) complete = false;
    manifest.packages[key] = {
      ...previous,
      pkgPath: pkgMap ? pkgMap[key] : previous.pkgPath ?? null,
      txHash: record?.txHash ?? previous.txHash ?? null,
      txHeight: record?.txHeight ?? previous.txHeight ?? null,
      deployedAt: record?.timestamp ?? previous.deployedAt ?? null,
      sourceHash: computedSourceHashes?.[key] ?? previous.sourceHash ?? null,
    };
  }
  manifest.status = complete ? 'pending-approval' : 'not-deployed';
  if (complete) {
    manifest.approval = {
      state: 'pending',
      codeSubmissionPolicy: 'inert',
      reason: 'waiting for a package approver to enable it',
      packagePaths: Object.values(manifest.packages).map((item) => item.pkgPath),
    };
  }

  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return { manifest };
}

/**
 * Read the live state of the policy realm and write the deployment manifest
 * plus a separate verification report.
 *
 * The verification results never go into the committed manifest: a verification
 * run must not be able to claim a deployment that did not happen.
 */
export async function updateManifest({
  manifestPath = join(repoRoot, 'data', 'deployment.onyx.json'),
  // The report lives next to the manifest by default: a run against a manifest
  // in another directory never writes into the repository.
  reportPath = null,
  seedPath = join(repoRoot, 'data', 'seed', 'statutes.seed.json'),
  rpcUrl = process.env.GNO_RPC_URL || DEFAULT_RPC_URLS[0],
  rpcUrls = rpcUrlList(process.env.GNO_RPC_URLS),
  chainId = process.env.GNO_CHAIN_ID || DEFAULT_CHAIN_ID,
  deployerAddress = null,
  packageTxHashes = {},
  seedTxHashes = {},
  deployedAt = null,
  // The committed manifest records what was deployed, not what a verifier saw.
  // When the seed writes the repository's own manifest, the verification result
  // only lands in the separate report file.
  verificationInManifest = true,
} = {}) {
  const manifest = await readJson(manifestPath);

  let seed = { calls: [], queries: [] };
  try {
    // The plan is read with its placeholders resolved, so the recorded
    // package paths are the ones that were actually called.
    seed = await loadSeedPlan(seedPath, {
      DEPLOYER_ADDRESS: deployerAddress || process.env.DEPLOYER_ADDRESS || '',
      GNO_DEPLOYER_ADDRESS: process.env.GNO_DEPLOYER_ADDRESS || '',
    });
  } catch {
    /* the manifest still gets written without the seed plan */
  }

  manifest.schema = MANIFEST_SCHEMA;
  manifest.network = manifest.network || 'onyx-testnet';
  manifest.chainId = chainId;
  manifest.rpcUrl = rpcUrl;
  manifest.rpcUrls = rpcUrls;
  manifest.gnowebUrl = manifest.gnowebUrl || 'https://onyx.testnets.gno.land';
  if (deployerAddress) manifest.deployerAddress = deployerAddress;
  if (deployedAt) manifest.deployedAt = deployedAt;

  const pkgMap = packagePathsFor(deployerAddress || manifest.deployerAddress);
  const packageRecords = normalizeTxRecords(packageTxHashes);
  manifest.packages = manifest.packages || {};
  for (const key of ['pure', 'policy', 'treasury']) {
    const previous = manifest.packages[key] || {};
    const record = packageRecords[key];
    manifest.packages[key] = {
      ...previous,
      pkgPath: pkgMap ? pkgMap[key] : previous.pkgPath ?? null,
      txHash: record?.txHash ?? previous.txHash ?? null,
      txHeight: record?.txHeight ?? previous.txHeight ?? null,
      deployedAt: record?.timestamp ?? previous.deployedAt ?? null,
      sourceHash: previous.sourceHash ?? null,
    };
  }
  // The deployment is complete when every package carries a transaction hash,
  // whether that hash was recorded by this run or by the deploy script before.
  const complete = ['pure', 'policy', 'treasury'].every(
    (key) => Boolean(manifest.packages[key].txHash),
  );

  // Statutes and receipts come from the seed plan labels.
  const seedRecords = normalizeTxRecords(seedTxHashes);
  const statutes = seed.calls
    .filter((call) => call.kind === 'statute')
    .map((call) => ({
      id: call.label,
      func: call.func,
      args: call.args,
      txHash: seedRecords[call.label]?.txHash || null,
      txHeight: seedRecords[call.label]?.txHeight || null,
      recordedAt: seedRecords[call.label]?.timestamp || null,
    }));
  const allowedCall = seed.calls.find((call) => call.kind === 'receipt-allowed');
  const haltedCall = seed.calls.find((call) => call.kind === 'receipt-halted');

  const rpc = new OnyxRpc({ rpcUrl, chainId });
  const live = { statutes: null, receipts: null, stats: null };
  const queries = [];
  for (const query of seed.queries || []) {
    try {
      const value = await rpc.qeval(query.pkgpath, query.expr);
      live[query.label] = value;
      queries.push({ label: query.label, expr: query.expr, status: 'ok', value });
    } catch (err) {
      const code = err instanceof RpcError ? err.code : 'UNEXPECTED_ERROR';
      const message = err && err.message ? err.message : String(err);
      live[query.label] = null;
      queries.push({
        label: query.label,
        expr: query.expr,
        status: code === RPC_CODE_EXEC_DISABLED ? 'blocked' : 'failed',
        code,
        message,
      });
    }
  }

  manifest.seed = {
    ...(manifest.seed || {}),
    statutes,
    receipts: {
      allowed: allowedCall
        ? {
            label: allowedCall.label,
            func: allowedCall.func,
            txHash: seedRecords[allowedCall.label]?.txHash || null,
            txHeight: seedRecords[allowedCall.label]?.txHeight || null,
            recordedAt: seedRecords[allowedCall.label]?.timestamp || null,
            args: allowedCall.args,
          }
        : null,
      halted: haltedCall
        ? {
            label: haltedCall.label,
            func: haltedCall.func,
            txHash: seedRecords[haltedCall.label]?.txHash || null,
            txHeight: seedRecords[haltedCall.label]?.txHeight || null,
            recordedAt: seedRecords[haltedCall.label]?.timestamp || null,
            args: haltedCall.args,
          }
        : null,
    },
    queries,
  };
  if (!complete) manifest.status = 'not-deployed';

  // The seed run's own verification result. It describes the seed, not the
  // deployment: the deployment status above only says "deployed" when every
  // package carries a transaction hash.
  const blocked = queries.some((query) => query.status === 'blocked');
  const failedQuery = queries.some((query) => query.status === 'failed');
  const verification = {
    status: blocked ? 'blocked' : failedQuery ? 'failed' : 'seeded',
    seedVerifiedAt: new Date().toISOString(),
    checks: queries.map(({ label, status, code, message }) => ({
      name: label,
      status: status === 'ok' ? 'PASS' : status === 'blocked' ? 'BLOCKED' : 'FAIL',
      ...(code ? { code } : {}),
      ...(message ? { detail: message } : {}),
    })),
  };

  // The repository's own manifest records what was deployed, never what a
  // verifier saw: the verification result only lives in the report file.
  const isCommittedManifest =
    resolve(manifestPath) === join(repoRoot, 'data', 'deployment.onyx.json');
  if (isCommittedManifest) {
    delete manifest.verification;
  } else {
    manifest.verification = verification;
  }

  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  // The verification result also lands in its own file: the committed
  // manifest records what was deployed, never what a verifier saw.
  const report = {
    schema: 'lintel.verification.v1',
    overall: blocked ? 'BLOCKED' : failedQuery ? 'FAIL' : 'PASS',
    verifiedAt: new Date().toISOString(),
    chainId,
    rpcUrl,
    rpcUrls,
    deployerAddress: manifest.deployerAddress || null,
    packages: Object.fromEntries(
      Object.entries(manifest.packages).map(([key, value]) => [key, value.pkgPath ?? null]),
    ),
    checks: verification.checks,
  };
  const targetReportPath =
    reportPath || join(dirname(resolve(manifestPath)), 'deployment.onyx.verify.json');
  await mkdir(dirname(targetReportPath), { recursive: true });
  await writeFile(targetReportPath, `${JSON.stringify(report, null, 2)}\n`);

  return { manifest, live, queries, report, verification };
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  const args = process.argv.slice(2);
  if (args.includes('--record-deployment')) {
    const packages = {
      pure: process.env.DEPLOY_PURE_RESULT || '',
      policy: process.env.DEPLOY_POLICY_RESULT || '',
      treasury: process.env.DEPLOY_TREASURY_RESULT || '',
    };
    const sourceHashes = {
      pure: process.env.DEPLOY_PURE_SOURCE_HASH || '',
      policy: process.env.DEPLOY_POLICY_SOURCE_HASH || '',
      treasury: process.env.DEPLOY_TREASURY_SOURCE_HASH || '',
    };
    recordDeployment({
      manifestPath: process.env.LINTEL_MANIFEST || undefined,
      deployerAddress: process.env.DEPLOYER_ADDRESS || null,
      packages,
      sourceHashes,
    })
      .then(({ manifest }) => {
        console.log(`manifest written: ${manifest.deployerAddress || '(no deployer address)'}`);
        console.log(JSON.stringify(manifest.packages, null, 2));
      })
      .catch((err) => {
        console.error(`manifest update failed: ${err && err.message ? err.message : err}`);
        process.exit(1);
      });
  } else {
    updateManifest()
      .then(({ manifest }) => {
        console.log(`manifest written: ${manifest.deployerAddress ? '' : ''}`);
        console.log(JSON.stringify(manifest.seed, null, 2));
      })
      .catch((err) => {
        console.error(`manifest update failed: ${err && err.message ? err.message : err}`);
        process.exit(1);
      });
  }
}
