/**
 * Deployment + seed plan access.
 *
 * Every package path shown in the UI comes from the committed deployment
 * manifest (data/deployment.onyx.json) or from the deployment library, never
 * from a hardcoded string in a component. When the manifest is not readable
 * (for example in a trimmed deployment bundle) the loader falls back to the
 * environment and says so, so the UI can report where a path came from.
 */

import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';

export interface DeploymentPackage {
  pkgPath?: string;
  txHash?: string | null;
}

export interface DeploymentManifest {
  schema?: string;
  network?: string;
  chainId?: string;
  rpcUrl?: string;
  gnowebUrl?: string;
  status?: 'deployed' | 'pending-approval' | 'not-deployed' | 'unknown';
  deployedAt?: string | null;
  deployerAddress?: string | null;
  packages?: Record<string, DeploymentPackage>;
  seed?: {
    statutes?: { id?: string; func?: string; args?: string[]; txHash?: string | null }[];
    receipts?: unknown;
    queries?: unknown;
  };
  verification?: {
    status?: string;
    verifiedAt?: string;
    checks?: { name?: string; status?: string; detail?: string; code?: string }[];
  };
}

export interface SeedCall {
  label: string;
  kind: string;
  pkgpath: string;
  func: string;
  args: string[];
}

export interface DeploymentPlan {
  /** Where the paths came from: the manifest, the environment, or nothing. */
  source: 'manifest' | 'environment' | 'missing';
  /** Whether the manifest records a complete, real deployment. */
  deploymentStatus: 'deployed' | 'pending-approval' | 'not-deployed' | 'unknown';
  /** Why the manifest could not be used, when it could not. */
  reason: string;
  /**
   * The environment variables that overrode a manifest value. An explicit
   * runtime setting wins over the committed manifest, and the UI says which
   * ones did.
   */
  overrides: string[];
  manifest: DeploymentManifest | null;
  manifestPath: string;
  seedCalls: SeedCall[];
  policyPackage: string;
  treasuryPackage: string;
  purePackage: string;
  rpcUrl: string;
  chainId: string;
  gnowebUrl: string;
}

const DEFAULT_POLICY = 'gno.land/r/deployer/lintel';
const DEFAULT_TREASURY = 'gno.land/r/deployer/treasury';
const DEFAULT_PURE = 'gno.land/p/deployer/lintel';
const DEFAULT_RPC = 'https://rpc.onyx.testnets.gno.land:443';
const DEFAULT_CHAIN = 'onyx-1';
const DEFAULT_GNOWEB = 'https://onyx.testnets.gno.land';

function candidateRoots(): string[] {
  const roots = [process.cwd()];
  const parent = resolve(process.cwd(), '..');
  if (parent !== process.cwd()) roots.push(parent);
  const grandparent = resolve(parent, '..');
  if (grandparent !== parent) roots.push(grandparent);
  return roots;
}

function manifestCandidates(): string[] {
  const paths: string[] = [];
  const configured = process.env.LINTEL_MANIFEST;
  if (configured) {
    paths.push(isAbsolute(configured) ? configured : resolve(process.cwd(), configured));
  }
  for (const root of candidateRoots()) {
    paths.push(resolve(root, 'data', 'deployment.onyx.json'));
  }
  return paths;
}

function seedCandidates(): string[] {
  const paths: string[] = [];
  const configured = process.env.LINTEL_SEED_PLAN;
  if (configured) {
    paths.push(isAbsolute(configured) ? configured : resolve(process.cwd(), configured));
  }
  for (const root of candidateRoots()) {
    paths.push(resolve(root, 'data', 'seed', 'statutes.seed.json'));
  }
  return paths;
}

function readJson(path: string): unknown {
  const raw = readFileSync(path, 'utf8');
  return JSON.parse(raw) as unknown;
}

/** Load the committed deployment manifest, or null with the reason why not. */
export function loadDeploymentManifest(): {
  manifest: DeploymentManifest | null;
  path: string;
  reason: string;
} {
  const tried: string[] = [];
  for (const candidate of manifestCandidates()) {
    tried.push(candidate);
    try {
      const parsed = readJson(candidate);
      if (parsed && typeof parsed === 'object') {
        return { manifest: parsed as DeploymentManifest, path: candidate, reason: '' };
      }
    } catch {
      /* try the next candidate */
    }
  }
  return {
    manifest: null,
    path: tried[0] ?? '',
    reason: `no readable deployment manifest (looked in ${tried.join(', ')})`,
  };
}

/** Load the seed call list used to register clauses on the chain. */
export function loadSeedCalls(): { calls: SeedCall[]; reason: string } {
  for (const candidate of seedCandidates()) {
    try {
      const parsed = readJson(candidate) as { calls?: SeedCall[] };
      if (parsed && Array.isArray(parsed.calls)) return { calls: parsed.calls, reason: '' };
    } catch {
      /* try the next candidate */
    }
  }
  return { calls: [], reason: 'no readable seed plan' };
}

/**
 * Resolve the deployment plan: package paths, RPC endpoint and the seed
 * call list, with the provenance of every value.
 */
export function loadDeploymentPlan(env: NodeJS.ProcessEnv = process.env): DeploymentPlan {
  const { manifest, path: manifestPath, reason } = loadDeploymentManifest();
  const { calls: seedCalls, reason: seedReason } = loadSeedCalls();

  const packages = manifest?.packages ?? {};
  const overrides: string[] = [];

  // An explicit environment setting wins over the committed manifest: the
  // environment is the runtime configuration, the manifest is the record of
  // the last deployment. Every override is reported so the UI can name it.
  const pick = (name: string, fromEnv: string | undefined, fromManifest: string | undefined, fallback: string) => {
    if (fromEnv && fromEnv !== fromManifest) overrides.push(name);
    return fromEnv || fromManifest || fallback;
  };

  const policyPackage = pick(
    'GNO_POLICY_PACKAGE',
    env.GNO_POLICY_PACKAGE,
    packages.policy?.pkgPath,
    DEFAULT_POLICY,
  );
  const treasuryPackage = pick(
    'GNO_TREASURY_PACKAGE',
    env.GNO_TREASURY_PACKAGE,
    packages.treasury?.pkgPath,
    DEFAULT_TREASURY,
  );
  const purePackage = pick('GNO_PURE_PACKAGE', env.GNO_PURE_PACKAGE, packages.pure?.pkgPath, DEFAULT_PURE);
  const rpcUrl = pick('GNO_RPC_URL', env.GNO_RPC_URL, manifest?.rpcUrl, DEFAULT_RPC);
  const chainId = pick('GNO_CHAIN_ID', env.GNO_CHAIN_ID, manifest?.chainId, DEFAULT_CHAIN);
  const gnowebUrl = pick('GNO_GNOWEB_URL', env.GNO_GNOWEB_URL, manifest?.gnowebUrl, DEFAULT_GNOWEB);

  const hasRuntimeConfiguration = Boolean(
    env.GNO_POLICY_PACKAGE ||
      env.GNO_TREASURY_PACKAGE ||
      env.GNO_PURE_PACKAGE ||
      env.GNO_RPC_URL ||
      env.GNO_CHAIN_ID ||
      env.GNO_GNOWEB_URL,
  );
  const source: DeploymentPlan['source'] = manifest ? 'manifest' : hasRuntimeConfiguration ? 'environment' : 'missing';
  const packagesSubmitted = Boolean(
    packages.pure?.txHash && packages.policy?.txHash && packages.treasury?.txHash,
  );
  const deploymentStatus: DeploymentPlan['deploymentStatus'] =
    manifest?.status === 'deployed'
      ? 'deployed'
      : manifest?.status === 'pending-approval' && packagesSubmitted
        ? 'pending-approval'
        : manifest?.status === 'not-deployed'
          ? 'not-deployed'
          : 'unknown';
  const notes = [reason, seedReason].filter(Boolean).join('; ');

  return {
    source,
    deploymentStatus,
    reason: notes,
    overrides,
    manifest,
    manifestPath,
    seedCalls,
    policyPackage,
    treasuryPackage,
    purePackage,
    rpcUrl,
    chainId,
    gnowebUrl,
  };
}

/** Only the seed calls that register a clause in the statute. */
export function clauseSeedCalls(calls: SeedCall[]): SeedCall[] {
  return calls.filter((call) => call.kind === 'statute' || call.func === 'RegisterClause');
}
