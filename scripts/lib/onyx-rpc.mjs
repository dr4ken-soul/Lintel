// Minimal Gno/Onyx JSON-RPC client shared by the seed and live-verification scripts.
//
// Transport notes (gno.land RPC docs):
//   * every endpoint is reachable with POST / and a JSON-RPC 2.0 body
//   * abci_query takes { path, data?, height?, prove? }; `data` is a byte array,
//     so over JSON-RPC it must be a base64 string
//   * module paths (vm/, auth/, bank/, params/) return their payload in
//     response.ResponseBase.Data, also base64
//   * a failed query is still HTTP 200: the error sits in response.ResponseBase.Error
//
// A node started with rpc.allow_code_execution = false refuses the queries that
// run code (vm/qeval, vm/qeval_json, vm/qrender, .app/simulate) and answers with
// an error whose message mentions the setting. That condition is reported as the
// explicit code RPC_CODE_EXEC_DISABLED so callers can distinguish "the node
// policy forbids this query" from "the realm is broken".

import { Buffer } from 'node:buffer';

export const RPC_CODE_EXEC_DISABLED = 'RPC_CODE_EXEC_DISABLED';
export const RPC_QUERY_FAILED = 'RPC_QUERY_FAILED';
export const RPC_TRANSPORT_ERROR = 'RPC_TRANSPORT_ERROR';

const CODE_EXEC_DISABLED_RE = /does not allow over RPC|rpc\.allow_code_execution\s*=\s*false/i;

export class RpcError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
    this.details = details;
  }
}

function isCodeExecDisabled(message) {
  return typeof message === 'string' && CODE_EXEC_DISABLED_RE.test(message);
}

/** Base64-encode a UTF-8 string for an abci_query `data` argument. */
export function encodeData(text) {
  return Buffer.from(String(text), 'utf8').toString('base64');
}

/** Decode a base64 payload, tolerating null and empty values. */
export function decodeData(base64) {
  if (base64 === null || base64 === undefined || base64 === '') return '';
  return Buffer.from(String(base64), 'base64').toString('utf8');
}

export class OnyxRpc {
  constructor({ rpcUrl, chainId, timeoutMs = 20000 } = {}) {
    if (!rpcUrl) throw new Error('rpcUrl is required');
    this.rpcUrl = rpcUrl.replace(/\/+$/, '');
    this.chainId = chainId || null;
    this.timeoutMs = timeoutMs;
    this.id = 0;
  }

  async call(method, params = {}) {
    this.id += 1;
    const body = { jsonrpc: '2.0', id: this.id, method, params };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response;
    try {
      response = await fetch(this.rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      throw new RpcError(RPC_TRANSPORT_ERROR, `transport failure calling ${method}: ${err.message}`, {
        method,
        rpcUrl: this.rpcUrl,
      });
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new RpcError(RPC_TRANSPORT_ERROR, `non-JSON response from ${method} (HTTP ${response.status})`, {
        method,
        httpStatus: response.status,
        bodyPreview: text.slice(0, 300),
      });
    }

    if (json && json.error) {
      const message = json.error.message || String(json.error);
      const code = isCodeExecDisabled(message) ? RPC_CODE_EXEC_DISABLED : RPC_QUERY_FAILED;
      throw new RpcError(code, message, {
        method,
        httpStatus: response.status,
        rpcErrorCode: json.error.code,
        rpcErrorData: json.error.data,
      });
    }

    if (!response.ok) {
      throw new RpcError(RPC_TRANSPORT_ERROR, `HTTP ${response.status} from ${method}`, {
        method,
        httpStatus: response.status,
      });
    }

    return json.result;
  }

  /**
   * Node status. Returns the `status` result object.
   * Falls back to the URI transport (GET /status) when POST is refused.
   */
  async status() {
    try {
      return await this.call('status', {});
    } catch (err) {
      const methodNotFound = err instanceof RpcError && err.details?.rpcErrorCode === -32601;
      if (!(err instanceof RpcError) || (err.code !== RPC_TRANSPORT_ERROR && !methodNotFound)) throw err;
      const url = `${this.rpcUrl}/status`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      let response;
      try {
        response = await fetch(url, {
          method: 'GET',
          headers: { accept: 'application/json' },
          signal: controller.signal,
        });
      } catch (uriError) {
        throw new RpcError(
          RPC_TRANSPORT_ERROR,
          `transport failure calling status over JSON-RPC (${err.message}) and over the URI transport (${uriError.message})`,
          { method: 'status', rpcUrl: this.rpcUrl },
        );
      } finally {
        clearTimeout(timer);
      }
      const text = await response.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        throw new RpcError(RPC_TRANSPORT_ERROR, `non-JSON response from the URI transport for status`, {
          method: 'status',
          httpStatus: response.status,
          bodyPreview: text.slice(0, 300),
        });
      }
      if (json && json.error) {
        const message = json.error.message || String(json.error);
        throw new RpcError(isCodeExecDisabled(message) ? RPC_CODE_EXEC_DISABLED : RPC_QUERY_FAILED, message, {
          method: 'status',
          httpStatus: response.status,
          rpcErrorCode: json.error.code,
        });
      }
      if (!response.ok) {
        throw new RpcError(RPC_TRANSPORT_ERROR, `HTTP ${response.status} from the URI transport for status`, {
          method: 'status',
          httpStatus: response.status,
        });
      }
      return json.result;
    }
  }

  /**
   * Run an abci_query and return the decoded textual payload.
   *
   * The JSON-RPC POST transport is tried first. When it fails at the transport
   * level (a proxy or an egress filter that blocks POST but allows GET), the
   * URI transport is used as a fallback: GET /abci_query?path="vm/qfile"&data="<base64>".
   *
   * Throws RpcError(RPC_CODE_EXEC_DISABLED) when the node refuses code execution.
   */
  async abciQuery(path, data = '') {
    const encoded = encodeData(data);
    let result;
    try {
      result = await this.call('abci_query', { path, data: encoded });
    } catch (err) {
      // A proxy that blocks POST either fails the transport outright or answers
      // with a JSON-RPC "method not found". Both are worth a retry over GET.
      const methodNotFound = err instanceof RpcError && err.details?.rpcErrorCode === -32601;
      if (!(err instanceof RpcError) || (err.code !== RPC_TRANSPORT_ERROR && !methodNotFound)) throw err;
      result = await this.callUri(path, encoded, err);
    }
    const base = result && result.response ? result.response : result || {};
    const responseBase = base.ResponseBase || base.responseBase || {};
    const error = responseBase.Error || base.Error || null;
    if (error) {
      const message = typeof error === 'string' ? error : JSON.stringify(error);
      const code = isCodeExecDisabled(message) ? RPC_CODE_EXEC_DISABLED : RPC_QUERY_FAILED;
      throw new RpcError(code, message, { path, data });
    }
    const payload = responseBase.Data !== undefined ? responseBase.Data : base.Data;
    return { text: decodeData(payload), raw: base };
  }

  /** URI transport fallback: GET /abci_query?path="..."&data="<base64>". */
  async callUri(path, encodedData, originalError) {
    const url = new URL(`${this.rpcUrl}/abci_query`);
    url.searchParams.set('path', path);
    url.searchParams.set('data', encodedData);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
    } catch (err) {
      throw new RpcError(
        RPC_TRANSPORT_ERROR,
        `transport failure calling ${path} over JSON-RPC (${originalError.message}) and over the URI transport (${err.message})`,
        { path, rpcUrl: this.rpcUrl },
      );
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new RpcError(RPC_TRANSPORT_ERROR, `non-JSON response from the URI transport for ${path}`, {
        path,
        httpStatus: response.status,
        bodyPreview: text.slice(0, 300),
      });
    }

    if (json && json.error) {
      const message = json.error.message || String(json.error);
      const code = isCodeExecDisabled(message) ? RPC_CODE_EXEC_DISABLED : RPC_QUERY_FAILED;
      throw new RpcError(code, message, {
        path,
        httpStatus: response.status,
        rpcErrorCode: json.error.code,
        rpcErrorData: json.error.data,
      });
    }

    if (!response.ok) {
      throw new RpcError(RPC_TRANSPORT_ERROR, `HTTP ${response.status} from the URI transport for ${path}`, {
        path,
        httpStatus: response.status,
      });
    }

    return json.result;
  }

  /** vm/qfile: list (or fetch) the files of a deployed package. */
  async qfile(pkgPath, file = '') {
    const target = file ? `${pkgPath}/${file}` : pkgPath;
    const { text } = await this.abciQuery('vm/qfile', target);
    return text;
  }

  /** vm/qeval: evaluate an expression in a deployed package. */
  async qeval(pkgPath, expression) {
    const { text } = await this.abciQuery('vm/qeval', `${pkgPath}.${expression}`);
    return text;
  }

  /** vm/qrender: call the package's Render() (optionally at a subpath). */
  async qrender(pkgPath, renderPath = '') {
    const { text } = await this.abciQuery('vm/qrender', `${pkgPath}:${renderPath}`);
    return text;
  }
}
