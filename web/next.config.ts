import type { NextConfig } from 'next';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The repository keeps a single shared `.env` at the repository root while the
 * web app lives in `web/`. Next.js only loads `.env*` files from its own
 * project root, so the root file is parsed here and copied into
 * `process.env` for any variable that is not already set. Values are never
 * logged and never inlined into the client bundle: `GROQ_API_KEY` stays
 * server-only because it is not prefixed with `NEXT_PUBLIC_`.
 */
function loadRootEnv(): void {
  const rootEnv = join(process.cwd(), '..', '.env');
  if (!existsSync(rootEnv)) return;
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

loadRootEnv();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: process.cwd(),
  poweredByHeader: false,
  images: {
    remotePatterns: [{ protocol: 'https', hostname: '**' }],
  },
};

export default nextConfig;
