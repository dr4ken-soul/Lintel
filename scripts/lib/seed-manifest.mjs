// Writes the deployment manifest after a seed run.
//
// Reads the label -> tx hash map that scripts/seed-onyx.sh collected, then
// queries the live policy realm and writes data/deployment.onyx.json.
// The hash map is passed by file path (not on the command line) so nothing
// sensitive ever appears in argv.

import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { updateManifest } from './manifest.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');

const hashFile = process.env.SEED_HASH_FILE;
const seedPath = process.env.SEED_PLAN || join(repoRoot, 'data', 'seed', 'statutes.seed.json');
const manifestPath = process.env.LINTEL_MANIFEST || join(repoRoot, 'data', 'deployment.onyx.json');

const seedTxHashes = {};
if (hashFile) {
  const raw = await readFile(hashFile, 'utf8');
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    const [label, hash] = line.split('\t');
    seedTxHashes[label] = hash || null;
  }
}

const { manifest } = await updateManifest({
  manifestPath,
  seedPath,
  deployerAddress: process.env.DEPLOYER_ADDRESS || null,
  seedTxHashes,
});

console.log(`manifest written: ${manifestPath} (status=${manifest.verification.status})`);
