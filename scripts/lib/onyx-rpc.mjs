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
//
// Endpoint selection: an ordered list of RPC URLs is tried in turn. The first
// URL that answers is used for the rest of the session. The official Onyx
// endpoint comes first and the BonyNode alternative second; the chain id is
// always onyx-1.

import { Buffer } from 'node:buffer';

export const RPC_CODE_EXEC_DISABLED = 'RPC_CODE_EXEC_DISABLED';
export const RPC_QUERY_FAILED = 'RPC_QUERY_FAILED';
export const RPC_TRANSPORT_ERROR = 'RPC_TRANSPORT_ERROR';

// The official Onyx endpoint and the BonyNode alternative, in that order.
export const DEFAULT_RPC_URLS = [
  'https://rpc.onyx.testnets.gno.land:443',
  'https://gno-onyx-rpc.bonynode.online',
];

export const DEFAULT_CHAIN_ID = 'onyx-1';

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

/**
 * The exported function names of a vm/qfuncs answer.
 *
 * The node answers with a JSON array of declarations; the name field is
 * called "FuncName" (some builds use "Name"). A non-JSON answer yields no
 * names rather than throwing: the caller decides whether that is a failure.
 */
export function parseFuncNames(text) {
  let parsed;
  try {
    parsed = JSON.parse(String(text ?? ''));
  } catch {
    return [];
  }
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.Funcs) ? parsed.Funcs : [];
  const names = [];
  for (const entry of list) {
    if (typeof entry === 'string') {
      names.push(entry);
      continue;
    }
    const name = entry?.FuncName ?? entry?.Name ?? entry?.name;
    if (typeof name === 'string' && name) names.push(name);
  }
  return names;
}

/** The ordered endpoint list: an explicit list, then a single URL, then the default. */
export function resolveRpcUrls({ rpcUrls, rpcUrl } = {}) {
  const list = [];
  for (const candidate of rpcUrls || []) {
    if (candidate) list.push(String(candidate));
  }
  if (rpcUrl) list.push(String(rpcUrl));
  if (list.length === 0) return [...DEFAULT_RPC_URLS];
  // de-duplicate, keep the order
  return [...new Set(list)];
}

export class OnyxRpc {
  constructor({ rpcUrl, rpcUrls, chainId, timeoutMs = 20000 } = {}) {
    const candidates = resolveRpcUrls({ rpcUrls, rpcUrl });
    if (!candidates.length) throw new Error('rpcUrl is required');
    this.rpcUrls = candidates;
    this.rpcUrl = candidates[0].replace(/\/+$/, '');
    // The tooling only ever targets the Onyx testnet: a different chain id is
    // a configuration error, not something to discover at query time.
    const resolvedChain = chainId || DEFAULT_CHAIN_ID;
    if (resolvedChain !== DEFAULT_CHAIN_ID) {
      throw new Error(`unsupported chain id "${resolvedChain}": only ${DEFAULT_CHAIN_ID} is supported`);
    }
    this.chainId = resolvedChain;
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

  /**
   * vm/qfuncs: the exported functions of a deployed package.
   *
   * The answer is a JSON array of function declarations. The parsed names are
   * returned so callers can assert that the public surface is present; the raw
   * text is kept for the report.
   */
  async qfuncs(pkgPath, file = '') {
    const target = file ? `${pkgPath}/${file}` : pkgPath;
    const { text, raw } = await this.abciQuery('vm/qfuncs', target);
    return { text, names: parseFuncNames(text), raw };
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

  /**
   * bank/balances/<addr>: the spendable balance of an account, in ugnot.
   *
   * The node answers with the amino JSON of the coin list. Only the ugnot
   * denom is counted; every other denom is ignored because it cannot pay a
   * gas fee or a storage deposit.
   */
  async balance(address) {
    const { text } = await this.abciQuery(`bank/balances/${address}`);
    const trimmed = text.trim();
    if (!trimmed) return 0;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new RpcError(RPC_QUERY_FAILED, `the balance of ${address} is not JSON: ${trimmed.slice(0, 120)}`, {
        path: `bank/balances/${address}`,
      });
    }
    const coins = Array.isArray(parsed) ? parsed : [parsed];
    let total = 0;
    for (const coin of coins) {
      // Some Gno nodes answer bank/balances with the compact string form
      // "50000000ugnot" instead of a coin object or array.
      if (typeof coin === 'string') {
        const match = /^(\d+)ugnot$/.exec(coin.trim());
        if (match) total += Number(match[1]);
        continue;
      }
      if (!coin || typeof coin !== 'object') continue;
      const denom = String(coin.denom ?? coin.Denom ?? '');
      if (denom !== 'ugnot') continue;
      const amount = Number(coin.amount ?? coin.Amount ?? 0);
      if (Number.isFinite(amount)) total += amount;
    }
    return total;
  }
}

/**
 * Try every endpoint in the list until one answers. Returns the working
 * client together with the URL that answered. When every endpoint fails, the
 * last transport error is thrown.
 */
/**
 * The approval state of every submitted package, as the chain sees it.
 *
 * The chain answers vm/qpkgmeta_json with the package status. A package that
 * was submitted under the "inert" policy and has not been enabled yet is
 * reported as inert and pending, with the reason. The state comes from the
 * chain, never from the local manifest, so the report cannot claim an
 * approval that did not happen.
 */
export async function readPackageStatuses(paths, { rpcUrls, rpcUrl, chainId, timeoutMs = 20000 } = {}) {
  const rpc = await connectRpc({ rpcUrls, rpcUrl, chainId, timeoutMs });
  const statuses = [];
  for (const path of paths) {
    try {
      const { text } = await rpc.abciQuery('vm/qpkgmeta_json', path);
      let meta = null;
      try {
        meta = JSON.parse(text);
      } catch {
        meta = { raw: text };
      }
      statuses.push({
        path,
        status: meta && typeof meta.status === 'string' ? meta.status : 'unknown',
        pending: Boolean(meta && meta.pending),
        reason: meta && typeof meta.reason === 'string' ? meta.reason : '',
        height: meta && meta.height !== undefined ? meta.height : null,
        error: '',
      });
    } catch (err) {
      statuses.push({
        path,
        status: 'unreadable',
        pending: false,
        reason: '',
        height: null,
        error: err && err.message ? err.message : String(err),
      });
    }
  }
  return statuses;
}

export async function connectRpc({ rpcUrls, rpcUrl, chainId, timeoutMs = 20000 } = {}) {
  const urls = resolveRpcUrls({ rpcUrls, rpcUrl });
  let lastError = null;
  for (const url of urls) {
    const client = new OnyxRpc({ rpcUrl: url, chainId, timeoutMs });
    try {
      await client.status();
      return client;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new RpcError(RPC_TRANSPORT_ERROR, 'no RPC endpoint answered');
}

/* ------------------------------------------------------------------ *
 * Command line: the balance probe used by the deploy script.
 * ------------------------------------------------------------------ */

function parseCli(argv) {
  const opts = {
    balance: false,
    packageStatus: false,
    paths: '',
    address: '',
    rpcUrl: '',
    rpcUrls: [],
    chainId: '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--balance') {
      opts.balance = true;
    } else if (arg === '--package-status') {
      opts.packageStatus = true;
    } else if (arg === '--paths') {
      opts.paths = argv[i + 1] ?? '';
      i += 1;
    } else if (arg === '--address') {
      opts.address = argv[i + 1] ?? '';
      i += 1;
    } else if (arg === '--rpc-url') {
      opts.rpcUrl = argv[i + 1] ?? '';
      i += 1;
    } else if (arg === '--rpc-urls') {
      opts.rpcUrls = (argv[i + 1] ?? '').split(/[\s,]+/).filter(Boolean);
      i += 1;
    } else if (arg === '--chain-id') {
      opts.chainId = argv[i + 1] ?? '';
      i += 1;
    } else throw new Error(`unknown argument: ${arg}`);
  }
  return opts;
}

const invokedDirectly = process.argv[1] && process.argv[1].endsWith('onyx-rpc.mjs');
if (invokedDirectly) {
  const opts = parseCli(process.argv.slice(2));

  if (opts.packageStatus) {
    const pathsFile = opts.paths;
    if (!pathsFile) {
      console.error('usage: node scripts/lib/onyx-rpc.mjs --package-status --paths FILE');
      process.exit(2);
    }
    const { readFileSync } = await import('node:fs');
    const entries = JSON.parse(readFileSync(pathsFile, 'utf8'));
    const statuses = await readPackageStatuses(
      entries.map((entry) => (Array.isArray(entry) ? entry[1] : entry)),
      { rpcUrls: opts.rpcUrls, rpcUrl: opts.rpcUrl, chainId: opts.chainId },
    );
    for (const entry of statuses) {
      const match = entries.find((item) => (Array.isArray(item) ? item[1] : item) === entry.path);
      const key = match ? (Array.isArray(match) ? match[0] : match) : entry.path;
      const state = entry.pending ? 'pending' : 'not-pending';
      console.log([key, entry.status, state, entry.reason || entry.error || ''].join('\t'));
    }
    process.exit(0);
  }
  if (!opts.balance || !opts.address) {
    console.error(
      'usage: node scripts/lib/onyx-rpc.mjs --balance --address g1... [--rpc-url URL] [--rpc-urls "URL URL"]',
    );
    process.exit(2);
  }
  // The endpoint list is tried in order: the official Onyx node first, the
  // BonyNode alternative second.
  const urls = resolveRpcUrls({ rpcUrls: opts.rpcUrls, rpcUrl: opts.rpcUrl });
  (async () => {
    let best = null;
    let lastError = null;
    for (const url of urls) {
      try {
        const rpc = new OnyxRpc({ rpcUrl: url, chainId: 'onyx-1' });
        await rpc.status();
        const amount = await rpc.balance(opts.address);
        if (best === null || amount > best) best = amount;
        if (amount > 0) {
          process.stdout.write(`${amount}\n`);
          return;
        }
      } catch (err) {
        lastError = err;
      }
    }
    if (best !== null) {
      process.stdout.write(`${best}\n`);
      return;
    }
    throw lastError instanceof Error
      ? lastError
      : new RpcError(RPC_TRANSPORT_ERROR, 'no RPC endpoint returned a balance');
  })()
    .catch((err) => {
      console.error(err && err.message ? err.message : String(err));
      process.exit(1);
    });
}
