import type { NextConfig } from 'next';
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * The repository keeps a single shared `.env` at the repository root while the
 * web app lives in `web/`. Next.js only loads `.env*` files from its own
 * project root, so the root file is parsed here and copied into
 * `process.env` for any variable that is not already set. Values are never
 * logged and never inlined into the client bundle: `GROQ_API_KEY` stays
 * server-only because it is not prefixed with `NEXT_PUBLIC_`.
 */
function loadRootEnv(): void {
  const candidates = [join(process.cwd(), '..', '.env'), join(process.cwd(), '.env')];
  for (const rootEnv of candidates) {
    if (!existsSync(rootEnv)) continue;
    const raw = readFileSync(rootEnv, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (!process.env[key]) process.env[key] = value;
    }
  }
}

loadRootEnv();

/**
 * The committed deployment manifest, inlined at build time.
 *
 * The manifest lives at the repository root, next to `scripts/`, while the
 * app can be built from `web/` or from a root copy of `web/`. A deployment
 * bundle does not carry the repository layout, so the manifest is read here,
 * at build time, and injected as a build-time constant. The app still reads
 * the file first when it can (a local checkout, a self-hosted deployment
 * with the repository layout), and falls back to this copy otherwise.
 *
 * Only public chain facts are inlined: the network, the chain id, the
 * package paths, the transaction hashes and the approval state. No secret is
 * ever part of the manifest.
 */
function loadDeploymentManifest(): string {
  const candidates = [
    join(process.cwd(), 'data', 'deployment.onyx.json'),
    join(process.cwd(), '..', 'data', 'deployment.onyx.json'),
    resolve(process.cwd(), '..', '..', 'data', 'deployment.onyx.json'),
  ];
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(readFileSync(candidate, 'utf8')) as unknown;
      if (parsed && typeof parsed === 'object') return JSON.stringify(parsed);
    } catch {
      /* an unreadable manifest is not a manifest */
    }
  }
  return '';
}

const manifestJson = loadDeploymentManifest();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: process.cwd(),
  poweredByHeader: false,
  // The deployment manifest, inlined at build time. Empty when the repository
  // has no manifest, which is the honest answer for an undeployed app.
  env: manifestJson ? { LINTEL_MANIFEST_JSON: manifestJson } : {},
  images: {
    remotePatterns: [{ protocol: 'https', hostname: '**' }],
  },
};

export default nextConfig;
