# Lintel

Lintel turns a plain-language rule into a living onchain statute on the Gno
**Onyx** testnet, and records every crossing that the policy realm judged in
a customs crossing ledger.

## Demo video

Watch the hackathon demo on YouTube: https://youtu.be/Nzpmjq8Fmp0

The film (110.5s, 1920×1080) shows a 900,000 ugnot payout halted on
clause `01-amount-cap` before any coin moves, and every judgement leaving
a receipt in the crossings ledger. The production package (final MP4,
deterministic HTML source, narration, music, SFX, credits and re-render
instructions) lives in `demo-video/` on the `demo-video` branch.

The repository is a **monorepo**. The product is the Next.js app in `web/`;
the Onyx deployment and verification tooling lives in `scripts/`.

```
.
├── web/                  Next.js 15 app (App Router) — the product
│   ├── src/app/          routes, API routes, global CSS, favicon
│   ├── src/components/   header, bottom nav, canvas, footer, dialog, panels
│   ├── src/lib/          Gno client/server, wallet adapter, state reducer
│   ├── src/fonts/        self-hosted Newsreader, Instrument Sans, JetBrains Mono
│   ├── e2e/              Playwright specs
│   └── tests/unit/       Vitest specs
├── scripts/              Onyx deploy / seed / verify tooling
├── data/seed/            statute seed plan
├── pnpm-workspace.yaml   workspace definition
└── vercel.json           deployment configuration
```

## Setup

The workspace uses **pnpm** (one lockfile at the root: `pnpm-lock.yaml`).

```bash
pnpm install          # installs web/ and the workspace
pnpm dev              # development server on http://localhost:3000
pnpm build            # production build of web/ (.next inside web/)
pnpm start            # serve the production build
```

Node **20.9+** is required (Next 15 / React 19).

## Environment

One `.env` at the repository root is read by both the scripts and the web app
(`web/next.config.ts` copies missing root variables into `process.env`).
Copy `.env.example` to `.env` and fill it in:

| Variable | Scope | Purpose |
| --- | --- | --- |
| `GNO_RPC_URL` | server | Public Onyx JSON-RPC endpoint |
| `GNO_CHAIN_ID` | server | Chain id shown in the UI (`onyx-1`) |
| `GNO_GNOWEB_URL` | server | GnoWeb base URL for the realm links |
| `GNO_POLICY_PACKAGE` | server | Policy realm package path |
| `GNO_TREASURY_PACKAGE` | server | Treasury realm package path |
| `GNO_PURE_PACKAGE` | server | Pure package path |
| `GROQ_API_KEY` | server | Groq key for `/api/compile` and `/api/redteam` |
| `NEXT_PUBLIC_DEPLOYMENT_MANIFEST` | public | Path to the committed deployment manifest |
| `GNO_DEPLOYER_MNEMONIC` | scripts only | Onyx deployer phrase; never committed, never passed as an argument |

`GROQ_API_KEY` and `GNO_DEPLOYER_MNEMONIC` are secrets. They belong in the
Vercel project environment and in a local, git-ignored `.env` — never in chat,
never in the repository, never in a client bundle.

## Tests

```bash
pnpm typecheck       # tsc --noEmit
pnpm test            # Vitest unit suite (web/tests/unit)
pnpm test:e2e        # Playwright (build first, or let Playwright start the server)
pnpm test:scripts    # Node test runner over the Onyx scripts
```

Playwright runs against the production build. It starts `next start` itself
unless `PLAYWRIGHT_BASE_URL` points at an already running server. To exercise
the live rendering path without a chain, run it against the local stub node:

```bash
pnpm build
LINTEL_STUB_RPC=1 pnpm test:e2e
```

The stub (`web/scripts/stub-node.mjs`) reproduces the Onyx response shape and
never touches a network.

## Live deployment

`vercel.json` builds the Next.js app that lives in `web/` **from the repository
root**. It does not build the old `dist/` static site.

```json
{
  "framework": "nextjs",
  "installCommand": "pnpm install --frozen-lockfile",
  "buildCommand": "cd web && pnpm build",
  "outputDirectory": "web/.next"
}
```

Deploy from the repository root:

```bash
vercel deploy --prod --yes
```

Required environment variables in the Vercel project: `GNO_RPC_URL`,
`GNO_CHAIN_ID`, `GNO_POLICY_PACKAGE`, `GNO_TREASURY_PACKAGE`, and
`GROQ_API_KEY` if the compile and red-team routes should work in production.
`NEXT_PUBLIC_*` values are baked in at build time, so changing one requires a
new build.

## Honest states

The UI never fabricates chain state:

- the header badge and the footer colophon read the same `/api/health` probe,
  so the chrome cannot tell two different stories
- a node running with `rpc.allow_code_execution = false` is reported as
  refusing realm code, not as an empty but clean ledger
- the ledger prints the exact reason it could not be read
- a missing Groq key is reported as a missing key (`503 GROQ_NOT_CONFIGURED`),
  never as a fabricated clause

## Known blockers

- **The Onyx RPC is a public testnet endpoint.** When it is unreachable the
  vault, inspect and integrate pages render the failure reason instead of
  data. That is the designed behaviour, not a bug, but it does mean those
  screens can look empty during an outage.
- **`GROQ_API_KEY` is not in the repository.** Without it, `/api/compile` and
  `/api/redteam` answer `503 GROQ_NOT_CONFIGURED`; the rest of the app is
  unaffected. Add it in the Vercel project environment to enable them.
- **Realm code execution is disabled on some Onyx nodes.** The inspector
  reports the refusal rather than a verdict; registering a compiled clause
  against such a node is not possible.
- **The wallet connection needs the Adena extension.** Without it the connect
  button says so and the app stays read-only.
- **The older static site under `public/` is still in the repository** and is
  still covered by `pnpm test:scripts`. It is no longer what Vercel deploys.
