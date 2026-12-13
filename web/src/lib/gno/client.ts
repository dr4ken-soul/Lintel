/**
 * Live Onyx (Gno) JSON-RPC client.
 *
 * Transport rules that the node enforces:
 *   * every endpoint is POST / with a JSON-RPC 2.0 body
 *   * abci_query takes { path, data?, height?, prove? } and `data` is a byte
 *     array, so over JSON-RPC it must be a base64 string
 *   * module payloads come back base64 encoded in response.ResponseBase.Data
 *   * a failed query is still HTTP 200: the error sits in
 *     response.ResponseBase.Error
 *   * a node started with rpc.allow_code_execution = false refuses the
 *     code-running queries (vm/qeval, vm/qrender) with an error mentioning
 *     that setting; it is reported as RPC_CODE_EXEC_DISABLED so the UI can
 *     distinguish "node policy" from "broken realm".
 *
 * Endpoint order: the official Onyx node comes first and the BonyNode
 * alternative second. A node that is unreachable or times out did not answer
 * the question the app asked, so the client moves to the next endpoint in the
 * list instead of reporting the first endpoint's failure as the chain's
 * failure. The reason survives: when every endpoint refuses code execution,
 * that is what the caller is told.
 *
 * A failed endpoint is put on a short cooldown, so a node that is down does
 * not cost every later request its full timeout. The official endpoint keeps
 * its place at the front of the list: it is still tried first once it is
 * reachable again.
 */

export const RPC_CODE_EXEC_DISABLED = 'RPC_CODE_EXEC_DISABLED';
export const RPC_QUERY_FAILED = 'RPC_QUERY_FAILED';
export const RPC_TRANSPORT_ERROR = 'RPC_TRANSPORT_ERROR';

export type RpcErrorCode =
  | typeof RPC_CODE_EXEC_DISABLED
  | typeof RPC_QUERY_FAILED
  | typeof RPC_TRANSPORT_ERROR;

const CODE_EXEC_DISABLED_RE = /does not allow over RPC|rpc\.allow_code_execution\s*=\s*false/i;

/** How long a failed endpoint is skipped before it is tried again. */
const ENDPOINT_COOLDOWN_MS = 60_000;

export class OnyxRpcError extends Error {
  readonly code: RpcErrorCode;
  readonly details: Record<string, unknown>;

  constructor(code: RpcErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'OnyxRpcError';
    this.code = code;
    this.details = details;
  }
}

export interface OnyxRpcOptions {
  /** The first endpoint to try. */
  rpcUrl?: string;
  /** The rest of the ordered endpoint list. */
  rpcUrls?: string[];
  chainId?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface NodeStatus {
  node_info?: { network?: string; moniker?: string; version?: string };
  sync_info?: { latest_block_height?: string; latest_block_time?: string };
  validator_info?: { voting_power?: string };
  [key: string]: unknown;
}

/** Base64-encode a UTF-8 string for an abci_query `data` argument. */
export function encodeQueryData(text: string): string {
  return Buffer.from(String(text), 'utf8').toString('base64');
}

/** Decode a base64 payload, tolerating null and empty values. */
export function decodeQueryData(base64: string | null | undefined): string {
  if (base64 === null || base64 === undefined || base64 === '') return '';
  return Buffer.from(String(base64), 'base64').toString('utf8');
}

function isCodeExecDisabled(message: string): boolean {
  return CODE_EXEC_DISABLED_RE.test(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** The ordered endpoint list: the explicit list first, then the single URL. */
export function resolveOnyxRpcUrls({
  rpcUrls,
  rpcUrl,
}: { rpcUrls?: string[]; rpcUrl?: string } = {}): string[] {
  const list: string[] = [];
  if (rpcUrl) list.push(String(rpcUrl));
  for (const candidate of rpcUrls || []) {
    if (candidate) list.push(String(candidate));
  }
  return [...new Set(list)];
}

export class OnyxRpc {
  /** The endpoint list, in the order the endpoints are tried. */
  readonly rpcUrls: string[];
  /** The endpoint the client tries first. */
  readonly rpcUrl: string;
  readonly chainId: string | null;
  readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private requestId = 0;
  private activeIndex = 0;
  /** Endpoint -> the time until which it is skipped. */
  private readonly cooldown = new Map<string, number>();

  constructor(options: OnyxRpcOptions = {}) {
    const urls = resolveOnyxRpcUrls(options).map((entry) => entry.replace(/\/+$/, ''));
    if (!urls.length) throw new Error('rpcUrl is required');
    this.rpcUrls = urls;
    this.rpcUrl = urls[0] as string;
    this.chainId = options.chainId ?? null;
    this.timeoutMs = options.timeoutMs ?? 20_000;
    const impl = options.fetchImpl ?? globalThis.fetch;
    if (typeof impl !== 'function') throw new Error('fetch is not available in this runtime');
    this.fetchImpl = impl;
  }

  /**
   * Run an operation against the endpoint list.
   *
   * The endpoints are tried in order, starting at the one that answered last.
   * A failure that means "this endpoint did not answer" (a transport failure,
   * a timeout, or a node that refuses code execution) moves on to the next
   * endpoint. The last failure is what the caller sees, and when every
   * endpoint refused code execution that refusal is what the caller sees.
   */
  private async eachEndpoint<T>(operation: (endpoint: string) => Promise<T>): Promise<T> {
    const now = Date.now();
    const order = this.orderedEndpoints(now);
    let lastError: OnyxRpcError | null = null;
    let policyRefusal: OnyxRpcError | null = null;
    let onlyPolicyRefusals = true;

    for (const endpoint of order) {
      try {
        const result = await operation(endpoint);
        this.activeIndex = this.rpcUrls.indexOf(endpoint);
        this.cooldown.delete(endpoint);
        return result;
      } catch (error) {
        if (!(error instanceof OnyxRpcError)) throw error;
        lastError = error;
        if (error.code === RPC_CODE_EXEC_DISABLED) {
          policyRefusal = error;
        } else {
          onlyPolicyRefusals = false;
        }
        // A node that could not be reached is skipped for a while, so the
        // next request does not pay its timeout again.
        if (error.code === RPC_TRANSPORT_ERROR) {
          this.cooldown.set(endpoint, Date.now() + ENDPOINT_COOLDOWN_MS);
        }
      }
    }

    if (policyRefusal && onlyPolicyRefusals) throw policyRefusal;
    throw lastError ?? new OnyxRpcError(RPC_TRANSPORT_ERROR, 'no endpoint answered the request');
  }

  /** The endpoints to try, in order, with the cooled down ones last. */
  private orderedEndpoints(now: number): string[] {
    const fresh: string[] = [];
    const cooling: string[] = [];
    for (const endpoint of this.rpcUrls) {
      const until = this.cooldown.get(endpoint) ?? 0;
      if (until > now) cooling.push(endpoint);
      else fresh.push(endpoint);
    }
    // Every endpoint is cooling: try them all again rather than give up.
    if (!fresh.length) {
      this.cooldown.clear();
      return [...this.rpcUrls];
    }
    return [...fresh, ...cooling];
  }

  async call(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    return this.eachEndpoint((endpoint) => this.callEndpoint(endpoint, method, params));
  }

  private async callEndpoint(
    endpoint: string,
    method: string,
    params: Record<string, unknown>,
  ): Promise<unknown> {
    this.requestId += 1;
    const body = { jsonrpc: '2.0', id: this.requestId, method, params };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      throw new OnyxRpcError(
        RPC_TRANSPORT_ERROR,
        `transport failure calling ${method}: ${(error as Error).message}`,
        { method, rpcUrl: endpoint },
      );
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new OnyxRpcError(
        RPC_TRANSPORT_ERROR,
        `non-JSON response from ${method} (HTTP ${response.status})`,
        { method, httpStatus: response.status, bodyPreview: text.slice(0, 300) },
      );
    }

    if (isRecord(json) && json.error) {
      const raw = json.error;
      const message = isRecord(raw) && typeof raw.message === 'string' ? raw.message : String(raw);
      const code = isCodeExecDisabled(message) ? RPC_CODE_EXEC_DISABLED : RPC_QUERY_FAILED;
      throw new OnyxRpcError(code, message, {
        method,
        httpStatus: response.status,
        rpcErrorCode: isRecord(raw) ? raw.code : undefined,
      });
    }

    if (!response.ok) {
      throw new OnyxRpcError(RPC_TRANSPORT_ERROR, `HTTP ${response.status} from ${method}`, {
        method,
        httpStatus: response.status,
      });
    }

    return isRecord(json) ? json.result : json;
  }

  /** Node status. */
  async status(): Promise<NodeStatus> {
    const result = await this.call('status', {});
    return isRecord(result) ? (result as NodeStatus) : {};
  }

  /** Run an abci_query and return the decoded textual payload. */
  async abciQuery(path: string, data = ''): Promise<{ text: string; raw: unknown }> {
    return this.eachEndpoint(async (endpoint) => {
      const result = await this.callEndpoint(endpoint, 'abci_query', {
        path,
        data: encodeQueryData(data),
      });
      const base =
        isRecord(result) && isRecord(result.response)
          ? (result.response as Record<string, unknown>)
          : isRecord(result)
            ? result
            : {};
      const responseBase = isRecord(base.ResponseBase)
        ? (base.ResponseBase as Record<string, unknown>)
        : isRecord(base.responseBase)
          ? (base.responseBase as Record<string, unknown>)
          : {};

      const error = responseBase.Error ?? base.Error ?? null;
      if (error) {
        // The node reports a failed query inside ResponseBase.Error and puts
        // the human-readable trace in ResponseBase.Log. The log carries the
        // reason (for example "package not found"), so it is preferred over
        // the type.
        const log = typeof responseBase.Log === 'string' ? responseBase.Log : '';
        const type = typeof error === 'string' ? error : JSON.stringify(error);
        const message = log.trim() || type;
        const code = isCodeExecDisabled(message) ? RPC_CODE_EXEC_DISABLED : RPC_QUERY_FAILED;
        throw new OnyxRpcError(code, message, {
          path,
          data,
          errorType: type,
          rpcUrl: endpoint,
        });
      }

      const payload = responseBase.Data !== undefined ? responseBase.Data : base.Data;
      return { text: decodeQueryData(payload as string | null | undefined), raw: result };
    });
  }

  /** vm/qfile: list (or fetch) the files of a deployed package. */
  async qfile(pkgPath: string, file = ''): Promise<string> {
    const target = file ? `${pkgPath}/${file}` : pkgPath;
    const { text } = await this.abciQuery('vm/qfile', target);
    return text;
  }

  /** vm/qeval: evaluate an expression in a deployed package. */
  async qeval(pkgPath: string, expression: string): Promise<string> {
    const { text } = await this.abciQuery('vm/qeval', `${pkgPath}.${expression}`);
    return text;
  }

  /** vm/qrender: call the package's Render() (optionally at a sub-path). */
  async qrender(pkgPath: string, renderPath = ''): Promise<string> {
    const { text } = await this.abciQuery('vm/qrender', `${pkgPath}:${renderPath}`);
    return text;
  }
}

export function createOnyxRpcFromEnv(env: NodeJS.ProcessEnv = process.env): OnyxRpc {
  const rpcUrls = (env.GNO_RPC_URLS || '')
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
  const rpcUrl = env.GNO_RPC_URL ?? rpcUrls[0] ?? 'https://rpc.onyx.testnets.gno.land:443';
  const chainId = env.GNO_CHAIN_ID ?? 'onyx-1';
  return new OnyxRpc({ rpcUrl, rpcUrls, chainId });
}
