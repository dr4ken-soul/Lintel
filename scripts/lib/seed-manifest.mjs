// Writes the deployment manifest after a seed run, and resolves the seed plan.
//
// Reads the label -> tx hash map that scripts/seed-onyx.sh collected, then
// queries the live policy realm and writes data/deployment.onyx.json.
// The hash map is passed by file path (not on the command line) so nothing
// sensitive ever appears in argv.
//
// The seed plan carries placeholders instead of literal package paths:
//   {POLICY_PKG}    gno.land/r/<deployer>/lintel
//   {TREASURY_PKG}  gno.land/r/<deployer>/treasury
//   {PURE_PKG}      gno.land/p/<deployer>/lintel
//   {AGENT_ADDR}    the funded deployer address
// They are resolved from the environment, so the committed plan never names a
// namespace that does not exist on the chain.
//
// The manifest only claims a deployment when the deployer address and the
// transaction hash of every package are known; until then its `status` stays
// `not-deployed` and every transaction hash is null.
//
// Command line:
//   node scripts/lib/seed-manifest.mjs              write the manifest
//   node scripts/lib/seed-manifest.mjs --print      print the resolved plan
//   node scripts/lib/seed-manifest.mjs --calls      print the calls, tab separated

import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { updateManifest, loadSeedPlan } from './manifest.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');

const hashFile = process.env.SEED_HASH_FILE;
const seedPath = process.env.SEED_PLAN || join(repoRoot, 'data', 'seed', 'statutes.seed.json');
const manifestPath = process.env.LINTEL_MANIFEST || join(repoRoot, 'data', 'deployment.onyx.json');

/** The label -> {txHash, txHeight, timestamp} map collected by the seed script. */
export async function readHashMap(path = hashFile) {
  const records = {};
  if (!path) return records;
  const raw = await readFile(path, 'utf8');
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    const [label, hash, height, timestamp] = line.split('\t');
    records[label] = { txHash: hash || null, txHeight: height || null, timestamp: timestamp || null };
  }
  return records;
}

const mode = process.argv[2] || '';
const planPath = process.argv[3] || seedPath;

if (mode === '--print') {
  const plan = await loadSeedPlan(planPath);
  for (const call of plan.calls || []) {
    console.log(`would call ${call.pkgpath}.${call.func}(${(call.args || []).join(', ')})  [${call.label}]`);
  }
  for (const query of plan.queries || []) {
    console.log(`would query ${query.pkgpath}.${query.expr}  [${query.label}]`);
  }
} else if (mode === '--calls') {
  const plan = await loadSeedPlan(planPath);
  for (const call of plan.calls || []) {
    process.stdout.write(
      [call.label, call.pkgpath, call.func, call.send || '-', JSON.stringify(call.args || [])].join('\t') + '\n',
    );
  }
} else {
  const seedTxHashes = await readHashMap();
  const { manifest, verification } = await updateManifest({
    manifestPath,
    seedPath,
    deployerAddress: process.env.DEPLOYER_ADDRESS || null,
    seedTxHashes,
  });

  console.log(
    `manifest written: ${manifestPath} (status=${manifest.status}, seed=${verification.status})`,
  );
}
