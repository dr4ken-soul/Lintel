/** Shared receipt action contract and transaction lifecycle helpers. */

export type ReceiptKind = 'call' | 'run';

export interface ReceiptAction {
  kind: ReceiptKind;
  network: string;
  rpcUrl: string;
  gnowebUrl: string;
  pkgPath: string;
  func: string;
  args: string[];
  gasFee: string;
  gasWanted: number;
  deposit: string;
}

export interface PollOptions {
  rpcUrl: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export interface PollResult {
  status: 'confirmed' | 'halted' | 'error';
  hash: string;
  height?: number;
  reason: string;
  gnowebUrl?: string;
}

export const POLL_INTERVAL_MS = 2_000;
export const POLL_TIMEOUT_MS = 30_000;
export const ONYX_RPC_URL = 'https://rpc.onyx.testnets.gno.land:443';
export const ONYX_GNOWEB_URL = 'https://onyx.testnets.gno.land';

/** The exact gnokey command for a call or run on the configured chain. */
export function buildGnokeyCommand(action: ReceiptAction, keyName: string): string {
  const args = action.args.map((arg) => `-args ${JSON.stringify(arg)}`).join(' ');
  return [
    `gnokey maketx ${action.kind}`,
    `-pkgpath ${JSON.stringify(action.pkgPath)}`,
    `-func ${JSON.stringify(action.func)}`,
    args,
    `-gas-fee ${action.gasFee}`,
    `-gas-wanted ${action.gasWanted}`,
    `-chainid ${action.network}`,
    `-remote ${action.rpcUrl}`,
    keyName,
  ].filter(Boolean).join(' ');
}

/** The exact MCP JSON-RPC tools/call payload for gnomcp. */
export function buildGnomcpInvocation(action: ReceiptAction): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: {
      name: action.kind === 'run' ? 'gno_run' : 'gno_call',
      arguments: {
        profile: action.network,
        realm: action.pkgPath,
        func: action.func,
        args: action.args,
      },
    },
  }, null, 2);
}

/** Find the canonical halt message in a transaction error. */
export function parseHaltReason(text: string): string {
  const match = /LINTEL_HALT:[^\r\n"']+/i.exec(text ?? '');
  return match?.[0] ?? '';
}

function findTransactionError(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(findTransactionError).filter(Boolean).join(' · ');
  if (!value || typeof value !== 'object') return '';
  const record = value as Record<string, unknown>;
  // Only the error-bearing fields are read: a transaction payload or an event
  // log can contain the word "error" without the transaction having failed.
  const parts: string[] = [];
  for (const key of ['error', 'Error', 'log', 'Log', 'message', 'messageLog', 'tx_result', 'responseBase', 'ResponseBase']) {
    if (!(key in record)) continue;
    const found = findTransactionError(record[key]);
    if (found) parts.push(found);
  }
  return parts.join(' · ');
}

/** Poll the node until the transaction is confirmed, halted, or the deadline passes. */
export async function pollTransaction(hash: string, options: PollOptions): Promise<PollResult> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const started = options.now?.() ?? Date.now();
  const maxAttempts = Math.ceil(POLL_TIMEOUT_MS / POLL_INTERVAL_MS);

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const response = await fetchImpl(`${options.rpcUrl.replace(/\/+$/, '')}/tx?hash=${encodeURIComponent(JSON.stringify(hash))}`);
      const json = (await response.json()) as { result?: Record<string, unknown>; error?: { message?: string } };
      if (!response.ok || json.error || !json.result) {
        const message = json.error?.message ?? `HTTP ${response.status}`;
        if (attempt < maxAttempts - 1) {
          await sleep(POLL_INTERVAL_MS);
          continue;
        }
        return { status: 'error', hash, reason: `the transaction was not found after 30 seconds: ${message}` };
      }

      const result = json.result;
      const height = Number(result.height ?? 0);
      const errorText = findTransactionError(result.tx_result ?? result);
      const halt = parseHaltReason(errorText);
      if (halt) return { status: 'halted', hash, height: height || undefined, reason: halt };
      if (errorText && /error|failed|panic/i.test(errorText)) {
        return { status: 'error', hash, height: height || undefined, reason: errorText };
      }
      if (height > 0) {
        return {
          status: 'confirmed',
          hash: typeof result.hash === 'string' && result.hash ? result.hash : hash,
          height,
          reason: '',
          gnowebUrl: gnowebTransactionUrl(hash),
        };
      }
    } catch (error) {
      if (attempt === maxAttempts - 1) {
        return { status: 'error', hash, reason: (error as Error).message };
      }
    }
    await sleep(POLL_INTERVAL_MS);
  }

  return { status: 'error', hash, reason: 'the transaction was not confirmed after 30 seconds' };
}

/** The public gnoweb transaction link for a hash. */
export function gnowebTransactionUrl(hash: string, gnowebUrl = 'https://onyx.testnets.gno.land'): string {
  const base = gnowebUrl.replace(/\/+$/, '');
  return `${base}/$search?q=${encodeURIComponent(`tx:${hash}`)}`;
}
