// Reads the live state of the policy realm and writes data/deployment.onyx.json.
//
// Called by scripts/seed-onyx.sh after the seed transactions are broadcast.
// A node with rpc.allow_code_execution = false cannot answer vm/qeval, so the
// manifest is still written (with the seed transaction hashes and the verbatim
// queries) and the verification section records the blocked code.

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OnyxRpc, RpcError, RPC_CODE_EXEC_DISABLED } from './onyx-rpc.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');

export async function updateManifest({
  manifestPath = join(repoRoot, 'data', 'deployment.onyx.json'),
  seedPath = join(repoRoot, 'data', 'seed', 'statutes.seed.json'),
  rpcUrl = process.env.GNO_RPC_URL || 'https://rpc.onyx.testnets.gno.land:443',
  chainId = process.env.GNO_CHAIN_ID || 'onyx-1',
  deployerAddress = null,
  packageTxHashes = {},
  seedTxHashes = {},
} = {}) {
  let manifest = {};
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  } catch {
    manifest = {};
  }

  let seed = { calls: [], queries: [] };
  try {
    seed = JSON.parse(await readFile(seedPath, 'utf8'));
  } catch {
    /* the manifest still gets written without the seed plan */
  }

  manifest.schema = manifest.schema || 'lintel.deployment.v1';
  manifest.network = manifest.network || 'onyx-testnet';
  manifest.chainId = chainId;
  manifest.rpcUrl = rpcUrl;
  manifest.deployedAt = manifest.deployedAt || new Date().toISOString();
  if (deployerAddress) manifest.deployerAddress = deployerAddress;

  const pkgMap = {
    pure: process.env.LINTEL_PURE_PKG_PATH || 'gno.land/p/deployer/lintel',
    policy: process.env.LINTEL_POLICY_PKG_PATH || 'gno.land/r/deployer/lintel',
    treasury: process.env.LINTEL_TREASURY_PKG_PATH || 'gno.land/r/deployer/treasury',
  };
  manifest.packages = manifest.packages || {};
  for (const [key, pkgPath] of Object.entries(pkgMap)) {
    manifest.packages[key] = {
      ...(manifest.packages[key] || {}),
      pkgPath,
      txHash: packageTxHashes[key] ?? manifest.packages[key]?.txHash ?? null,
    };
  }

  // Statutes and receipts come from the seed plan labels.
  const statutes = seed.calls
    .filter((call) => call.kind === 'statute')
    .map((call) => ({
      id: call.label,
      func: call.func,
      args: call.args,
      txHash: seedTxHashes[call.label] || null,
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
        ? { label: allowedCall.label, txHash: seedTxHashes[allowedCall.label] || null, args: allowedCall.args }
        : null,
      halted: haltedCall
        ? { label: haltedCall.label, txHash: seedTxHashes[haltedCall.label] || null, args: haltedCall.args }
        : null,
    },
    queries,
  };

  const blocked = queries.some((query) => query.status === 'blocked');
  const failedQuery = queries.some((query) => query.status === 'failed');
  manifest.verification = {
    ...(manifest.verification || {}),
    status: blocked ? 'blocked' : failedQuery ? 'failed' : 'seeded',
    seedVerifiedAt: new Date().toISOString(),
    checks: queries.map(({ label, status, code, message }) => ({
      name: label,
      status: status === 'ok' ? 'PASS' : status === 'blocked' ? 'BLOCKED' : 'FAIL',
      ...(code ? { code } : {}),
      ...(message ? { detail: message } : {}),
    })),
  };

  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return { manifest, live, queries };
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  updateManifest().then(({ manifest }) => {
    console.log(`manifest written: ${manifest.deployerAddress ? '' : ''}`);
    console.log(JSON.stringify(manifest.verification, null, 2));
  }).catch((err) => {
    console.error(`manifest update failed: ${err && err.message ? err.message : err}`);
    process.exit(1);
  });
}
