#!/usr/bin/env node
// Manifest tooling for the Lintel Onyx deployment.
//
//   node scripts/manifest.mjs update   [--manifest PATH] [--seed PATH]
//   node scripts/manifest.mjs show     [--manifest PATH]
//   node scripts/manifest.mjs init     [--manifest PATH]
//
// `update` reads the live state of the policy realm (vm/qeval) and rewrites
// data/deployment.onyx.json. A node with rpc.allow_code_execution = false
// cannot answer vm/qeval; in that case the manifest is still written and the
// verification section records the blocked code RPC_CODE_EXEC_DISABLED.
//
// Truthfulness: the manifest only claims a deployment when the deployer
// address and the transaction hash of every package are known. Until then its
// `status` is `not-deployed` and every transaction hash is null. The live
// verification results live in their own report file
// (data/deployment.onyx.verify.json); see scripts/verify-live.mjs.
//
// No secret is ever read or written by this script.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { updateManifest, MANIFEST_SCHEMA, MANIFEST_STATUS, emptyPackages } from './lib/manifest.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');

const DEFAULT_MANIFEST = join(repoRoot, 'data', 'deployment.onyx.json');
const DEFAULT_SEED = join(repoRoot, 'data', 'seed', 'statutes.seed.json');

// The manifest of a deployment that did not happen: every hash is null and
// the status says so.
const TEMPLATE = {
  schema: MANIFEST_SCHEMA,
  network: 'onyx-testnet',
  chainId: 'onyx-1',
  status: MANIFEST_STATUS.NOT_DEPLOYED,
  rpcUrl: 'https://rpc.onyx.testnets.gno.land:443',
  rpcUrls: ['https://rpc.onyx.testnets.gno.land:443', 'https://gno-onyx-rpc.bonynode.online'],
  gnowebUrl: 'https://onyx.testnets.gno.land',
  deployedAt: null,
  deployerAddress: null,
  packages: emptyPackages(),
  seed: { statutes: [], receipts: { allowed: null, halted: null } },
};

function parseArgs(argv) {
  const opts = {
    command: argv[0] || 'show',
    manifestPath: DEFAULT_MANIFEST,
    seedPath: DEFAULT_SEED,
  };
  if (opts.command === '-h' || opts.command === '--help') {
    console.log('usage: node scripts/manifest.mjs <update|show|init> [--manifest PATH] [--seed PATH]');
    process.exit(0);
  }
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`missing value for ${arg}`);
      i += 1;
      return value;
    };
    if (arg === '--manifest') opts.manifestPath = resolve(next());
    else if (arg === '--seed') opts.seedPath = resolve(next());
    else if (arg === '-h' || arg === '--help') {
      console.log(
        'usage: node scripts/manifest.mjs <update|show|init> [--manifest PATH] [--seed PATH]',
      );
      process.exit(0);
    } else throw new Error(`unknown argument: ${arg}`);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));

if (opts.command === 'init') {
  await mkdir(dirname(opts.manifestPath), { recursive: true });
  await writeFile(opts.manifestPath, `${JSON.stringify(TEMPLATE, null, 2)}\n`);
  console.log(`manifest initialized: ${opts.manifestPath} (status=${TEMPLATE.status})`);
} else if (opts.command === 'show') {
  const raw = await readFile(opts.manifestPath, 'utf8');
  console.log(raw.trimEnd());
} else if (opts.command === 'update') {
  const { manifest, verification, queries } = await updateManifest({
    manifestPath: opts.manifestPath,
    seedPath: opts.seedPath,
  });
  console.log(
    `manifest updated: ${opts.manifestPath} (status=${manifest.status}, seed=${verification.status})`,
  );
  for (const query of queries) {
    console.log(`  ${query.label}: ${query.status}${query.code ? ` (${query.code})` : ''}`);
  }
} else {
  console.error(`unknown command: ${opts.command}`);
  process.exit(2);
}
