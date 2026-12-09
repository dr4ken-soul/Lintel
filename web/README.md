# Lintel web

Next.js 15 App Router front end for Lintel: the Living Statute Sheet, the
Customs Crossing Ledger, the crossing inspector, and the integration
workbench that compiles a plain-language rule into a clause specification.

This package is one workspace member of the repository root (`pnpm-workspace.yaml`).
Run the commands from the repository root, or use `pnpm --filter lintel-web …`
from here.

## Stack

- Next.js 15 (App Router) + React 19 + strict TypeScript
- Tailwind CSS v4 via `@tailwindcss/postcss`
- `motion` for reveal animation (always on — the system has no reduced-motion
  branch)
- `zod` for request validation
- `@gnolang/gno-js-client` for the typed node provider
- `@adena-wallet/sdk` for the optional wallet connection
- `react-markdown` for rendering model output

## Design system

The tokens live in `src/app/globals.css` and are fixed:

| Token | Value | Role |
| --- | --- | --- |
| `paper` | `#F6F4EF` | page background |
| `sheet` | `#FFFFFF` | surfaces (sheets, panels) |
| `ink` | `#141413` | primary text, strong rules |
| `ink2` | `#5C5A54` | secondary text |
| `ink3` | `#6E6B62` | tertiary text, mono labels |
| `rule` | `#D9D5CB` | hairlines |
| `pass` | `#0D6E4B` | allowed / live |
| `halt` | `#B42318` | refused / halted |
| `warn` | `#9A6700` | attention |

- **Type**: Newsreader for display, Instrument Sans for UI, JetBrains Mono for
  chain artifacts. All three are self-hosted in `src/fonts/` and loaded with
  `next/font/local`, so a build never depends on a font CDN.
- **Numbers**: `font-variant-numeric: tabular-nums` is on globally.
- **Radius**: nothing rounds past 2px; the scale and a global rule enforce it.
- **Motion**: 120 / 180 / 240 / 480 ms, always on.
- **Chrome**: desktop header `h-14`, mobile header `h-12`, fixed `h-16` four-tab
  bottom bar on mobile, no hamburger anywhere.
- **Backdrop**: a native `<canvas>` paints faint registration marks. DPR is
  capped at 1.5, resize and scroll are coalesced into one `requestAnimationFrame`,
  and the loop pauses while the document is hidden.

## Commands

```bash
pnpm install       # from the repository root
pnpm --filter lintel-web dev        # development server
pnpm --filter lintel-web build      # production build
pnpm --filter lintel-web start      # serve the production build
pnpm --filter lintel-web typecheck  # tsc --noEmit
pnpm --filter lintel-web test       # vitest unit suite
pnpm --filter lintel-web test:e2e   # playwright
```

Playwright uses the production build. Run the build before `test:e2e`, or let
the Playwright web server start `next start` for you.

To exercise the live rendering path against a local stub of the Onyx node
(two ledger rows, one allowed and one halted):

```bash
pnpm build
LINTEL_STUB_RPC=1 pnpm test:e2e
```

The stub is `scripts/stub-node.mjs`; it reproduces the node's response shape
and never touches a chain.

## Routes

| Route | What it does |
|---|---|
| `/` | Overview: the value proposition, the statutes, the loop |
| `/s/[statute]` | Living Statute Sheet for one statute |
| `/vault` | Vault stats and the Customs Crossing Ledger |
| `/inspect` | Simulate a crossing against the live realm |
| `/integrate` | Compile a rule, red-team the clause, connect a wallet |

API routes: `POST /api/compile`, `POST /api/redteam`, `POST /api/inspect`,
`GET /api/health`.

## Environment

Copy `../.env` values or create `web/.env.local`. See `web/.env.example`.

| Variable | Purpose |
|---|---|
| `GNO_RPC_URL` | Public Onyx JSON-RPC endpoint |
| `GNO_CHAIN_ID` | Chain id shown in the UI |
| `GNO_POLICY_PACKAGE` | Policy realm package path |
| `GNO_TREASURY_PACKAGE` | Treasury realm package path |
| `GROQ_API_KEY` | Server-only key for `/api/compile` and `/api/redteam` |

`GROQ_API_KEY` is never sent to the browser. Without it the compile and
red-team routes answer `503 GROQ_NOT_CONFIGURED` instead of inventing a
result.

## Honest states

The UI never fabricates chain state:

- the header badge and the footer colophon read the same `/api/health` probe
- a node running with `rpc.allow_code_execution = false` is reported as
  refusing realm code, not as an empty but clean ledger
- the ledger prints the exact reason it could not be read
- a missing Groq key is reported as a missing key
