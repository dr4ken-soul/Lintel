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
 */

export const RPC_CODE_EXEC_DISABLED = 'RPC_CODE_EXEC_DISABLED';
export const RPC_QUERY_FAILED = 'RPC_QUERY_FAILED';
export const RPC_TRANSPORT_ERROR = 'RPC_TRANSPORT_ERROR';

export type RpcErrorCode =
  | typeof RPC_CODE_EXEC_DISABLED
  | typeof RPC_QUERY_FAILED
  | typeof RPC_TRANSPORT_ERROR;

const CODE_EXEC_DISABLED_RE = /does not allow over RPC|rpc\.allow_code_execution\s*=\s*false/i;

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
  rpcUrl: string;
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

export class OnyxRpc {
  readonly rpcUrl: string;
  readonly chainId: string | null;
  readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private requestId = 0;

  constructor(options: OnyxRpcOptions) {
    if (!options.rpcUrl) throw new Error('rpcUrl is required');
    this.rpcUrl = options.rpcUrl.replace(/\/+$/, '');
    this.chainId = options.chainId ?? null;
    this.timeoutMs = options.timeoutMs ?? 20_000;
    const impl = options.fetchImpl ?? globalThis.fetch;
    if (typeof impl !== 'function') throw new Error('fetch is not available in this runtime');
    this.fetchImpl = impl;
  }

  async call(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    this.requestId += 1;
    const body = { jsonrpc: '2.0', id: this.requestId, method, params };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(this.rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      throw new OnyxRpcError(
        RPC_TRANSPORT_ERROR,
        `transport failure calling ${method}: ${(error as Error).message}`,
        { method, rpcUrl: this.rpcUrl },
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
    const result = await this.call('abci_query', { path, data: encodeQueryData(data) });
    const base = isRecord(result) && isRecord(result.response) ? (result.response as Record<string, unknown>) : isRecord(result) ? result : {};
    const responseBase = isRecord(base.ResponseBase)
      ? (base.ResponseBase as Record<string, unknown>)
      : isRecord(base.responseBase)
        ? (base.responseBase as Record<string, unknown>)
        : {};

    const error = responseBase.Error ?? base.Error ?? null;
    if (error) {
      // The node reports a failed query inside ResponseBase.Error and puts the
      // human-readable trace in ResponseBase.Log. The log carries the reason
      // (for example "package not found"), so it is preferred over the type.
      const log = typeof responseBase.Log === 'string' ? responseBase.Log : '';
      const type = typeof error === 'string' ? error : JSON.stringify(error);
      const message = log.trim() || type;
      const code = isCodeExecDisabled(message) ? RPC_CODE_EXEC_DISABLED : RPC_QUERY_FAILED;
      throw new OnyxRpcError(code, message, { path, data, errorType: type });
    }

    const payload = responseBase.Data !== undefined ? responseBase.Data : base.Data;
    return { text: decodeQueryData(payload as string | null | undefined), raw: result };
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
  const rpcUrl = env.GNO_RPC_URL ?? 'https://rpc.onyx.testnets.gno.land:443';
  const chainId = env.GNO_CHAIN_ID ?? 'onyx-1';
  return new OnyxRpc({ rpcUrl, chainId });
}
