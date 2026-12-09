// Tests for the truthfulness of data/deployment.onyx.json.
//
// The committed manifest must never claim a deployment that did not happen:
// until a real deployment is recorded it says so explicitly, carries no
// transaction hashes, and the verification results live in a separate report
// file instead of being written back into the committed manifest.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordDeployment, packagePathsFor } from '../scripts/lib/manifest.mjs';

const repoRoot = resolve(fileURLToPath(import.meta.url), '..', '..');
const committedManifestPath = join(repoRoot, 'data', 'deployment.onyx.json');

test('the committed manifest states that nothing is deployed', async () => {
  const manifest = JSON.parse(await readFile(committedManifestPath, 'utf8'));
  assert.equal(manifest.schema, 'lintel.deployment.v2');
  assert.equal(manifest.status, 'not-deployed');
  assert.equal(manifest.chainId, 'onyx-1');
  assert.equal(manifest.deployedAt, null);
  assert.equal(manifest.deployerAddress, null);

  for (const key of ['pure', 'policy', 'treasury']) {
    const pkg = manifest.packages[key];
    assert.ok(pkg, `packages.${key} is present`);
    assert.equal(pkg.txHash, null, `packages.${key}.txHash is null`);
    assert.equal(pkg.txHeight, null, `packages.${key}.txHeight is null`);
    assert.equal(pkg.deployedAt, null, `packages.${key}.deployedAt is null`);
    assert.equal(pkg.sourceHash, null, `packages.${key}.sourceHash is null`);
  }

  // No live-looking hashes anywhere in the committed file.
  assert.doesNotMatch(JSON.stringify(manifest), /"[a-f0-9]{64}"/);
  assert.equal(manifest.verification, undefined);
});

test('package paths are derived from the deployer address', () => {
  assert.deepEqual(packagePathsFor('g1abc'), {
    pure: 'gno.land/p/g1abc/lintel',
    policy: 'gno.land/r/g1abc/lintel',
    treasury: 'gno.land/r/g1abc/treasury',
  });
  assert.equal(packagePathsFor(null), null);
});

test('recordDeployment writes the real deployer, paths and transaction records', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lintel-record-deployment-'));
  const manifestPath = join(dir, 'deployment.onyx.json');
  await writeFile(manifestPath, `${JSON.stringify({ schema: 'lintel.deployment.v2' }, null, 2)}\n`);

  const { manifest } = await recordDeployment({
    manifestPath,
    deployerAddress: 'g1abc',
    packages: {
      pure: 'hashpure 101 2026-01-01T00:00:00Z',
      policy: 'hashpolicy 102 2026-01-01T00:01:00Z',
      treasury: 'hashtreasury 103 2026-01-01T00:02:00Z',
    },
    sourceHashes: {
      pure: 'sha256:pure',
      policy: 'sha256:policy',
      treasury: 'sha256:treasury',
    },
    deployedAt: '2026-01-01T00:03:00Z',
  });

  assert.equal(manifest.status, 'deployed');
  assert.equal(manifest.deployerAddress, 'g1abc');
  assert.equal(manifest.deployedAt, '2026-01-01T00:03:00Z');
  assert.equal(manifest.packages.pure.pkgPath, 'gno.land/p/g1abc/lintel');
  assert.equal(manifest.packages.pure.txHash, 'hashpure');
  assert.equal(manifest.packages.pure.txHeight, '101');
  assert.equal(manifest.packages.pure.deployedAt, '2026-01-01T00:00:00Z');
  assert.equal(manifest.packages.pure.sourceHash, 'sha256:pure');
  assert.equal(manifest.packages.policy.sourceHash, 'sha256:policy');
  assert.equal(manifest.packages.treasury.sourceHash, 'sha256:treasury');

  const onDisk = JSON.parse(await readFile(manifestPath, 'utf8'));
  assert.equal(onDisk.status, 'deployed');
  assert.equal(onDisk.packages.treasury.txHash, 'hashtreasury');
});

test('recordDeployment without transaction records stays not-deployed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lintel-record-empty-'));
  const manifestPath = join(dir, 'deployment.onyx.json');
  await writeFile(manifestPath, '{}\n');

  const { manifest } = await recordDeployment({ manifestPath, deployerAddress: null, packages: {} });
  assert.equal(manifest.status, 'not-deployed');
  assert.equal(manifest.deployerAddress, null);
  for (const key of ['pure', 'policy', 'treasury']) {
    assert.equal(manifest.packages[key].txHash, null);
    assert.equal(manifest.packages[key].pkgPath, null);
  }
});
