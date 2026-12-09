/**
 * Realm inspection over the public Onyx RPC.
 *
 * The inspector reads a realm exactly as the node sees it:
 *   * vm/qfuncs — the exported function signatures of a realm
 *   * vm/qfile  — the file list of a package, and the exact bytes of a file
 *
 * Every number and every byte on the inspect route comes from those two
 * queries. When a query fails, the failure is reported; nothing is faked.
 */

import { createHash } from 'node:crypto';
import { OnyxRpc, OnyxRpcError, RPC_CODE_EXEC_DISABLED } from '../gno/client';

export interface RealmFunctionParam {
  name: string;
  type: string;
  value: string;
}

export interface RealmFunction {
  name: string;
  params: RealmFunctionParam[];
  results: RealmFunctionParam[];
  /** True when the first parameter is a realm: the function crosses. */
  crossing: boolean;
}

export interface RealmFile {
  name: string;
  path: string;
  sha256: string;
  bytes: number;
  source: string;
}

export interface CrossingEdge {
  file: string;
  caller: string;
  targetRealm: string;
  targetFunction: string;
  /** How the edge was found: a heuristic, always labelled as one. */
  heuristic: string;
}

export interface RealmScan {
  path: string;
  ok: boolean;
  error: string;
  code: string;
  functions: RealmFunction[];
  files: RealmFile[];
  edges: CrossingEdge[];
}

const REALM_PATH_RE = /^gno\.land\/r\/[a-z0-9_/-]+$/;

export function isRealmPath(path: string): boolean {
  return REALM_PATH_RE.test(path.trim());
}

/** SHA-256 of the exact bytes the node returned for a file. */
export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Parse the vm/qfuncs payload into function records. */
export function parseFunctionSignatures(payload: unknown): RealmFunction[] {
  if (!Array.isArray(payload)) return [];
  const functions: RealmFunction[] = [];
  for (const entry of payload) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const name = asString(record.FuncName ?? record.funcName ?? record.name);
    if (!name) continue;
    const params = Array.isArray(record.Params)
      ? record.Params.map((param) => {
          const item = (param ?? {}) as Record<string, unknown>;
          return {
            name: asString(item.Name ?? item.name),
            type: asString(item.Type ?? item.type),
            value: asString(item.Value ?? item.value),
          };
        })
      : [];
    const results = Array.isArray(record.Results)
      ? record.Results.map((result) => {
          const item = (result ?? {}) as Record<string, unknown>;
          return {
            name: asString(item.Name ?? item.name),
            type: asString(item.Type ?? item.type),
            value: asString(item.Value ?? item.value),
          };
        })
      : [];
    const crossing = params.length > 0 && /realm/i.test(params[0]?.type ?? '');
    functions.push({ name, params, results, crossing });
  }
  return functions;
}

/** Parse the newline separated file list returned by vm/qfile. */
export function parseFileList(payload: string): string[] {
  return payload
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

interface ImportBinding {
  alias: string;
  realm: string;
}

/** Realm imports found in a source file, e.g. treasury "gno.land/r/x/y". */
export function parseRealmImports(source: string): ImportBinding[] {
  const bindings: ImportBinding[] = [];
  const importBlock = /import\s*\(([\s\S]*?)\)/.exec(source);
  const blocks: string[] = importBlock?.[1] ? [importBlock[1]] : [];
  const singleLines = source.match(/^import\s+.*$/gm) ?? [];
  for (const line of singleLines) {
    if (!line.includes('"')) continue;
    const match = /^import\s+(?:(\w+)\s+)?"([^"]+)"/.exec(line.trim());
    if (!match) continue;
    const realm = match[2] ?? '';
    const alias = match[1] ?? realm.split('/').pop() ?? '';
    if (/^gno\.land\/r\//.test(realm) && alias) bindings.push({ alias, realm });
  }
  for (const block of blocks) {
    if (!block) continue;
    for (const line of block.split('\n')) {
      const match = /^\s*(?:(\w+)\s+)?"([^"]+)"/.exec(line);
      if (!match) continue;
      const realm = match[2] ?? '';
      const alias = match[1] ?? realm.split('/').pop() ?? '';
      if (/^gno\.land\/r\//.test(realm) && alias) bindings.push({ alias, realm });
    }
  }
  return bindings;
}

function functionBodies(source: string): { name: string; body: string }[] {
  const starts: { name: string; index: number }[] = [];
  const pattern = /^func\s+(?:\([^)]*\)\s*)?(\w+)\s*\(/gm;
  let match = pattern.exec(source);
  while (match) {
    starts.push({ name: match[1] ?? '', index: match.index });
    match = pattern.exec(source);
  }
  return starts.map((entry, index) => ({
    name: entry.name,
    body: source.slice(entry.index, starts[index + 1]?.index ?? source.length),
  }));
}

/**
 * Crossing matrix heuristic: for every function in the file, find calls into
 * another realm that the file imports. It is a text heuristic, not a compiler
 * analysis, and the UI labels it as such.
 */
export function buildCrossingMatrix(files: { name: string; source: string }[]): CrossingEdge[] {
  const edges: CrossingEdge[] = [];
  for (const file of files) {
    const bindings = parseRealmImports(file.source);
    if (bindings.length === 0) continue;
    for (const fn of functionBodies(file.source)) {
      for (const binding of bindings) {
        const callPattern = new RegExp(`\\b${binding.alias}\\.(\\w+)\\s*\\(`, 'g');
        let call = callPattern.exec(fn.body);
        while (call) {
          edges.push({
            file: file.name,
            caller: fn.name,
            targetRealm: binding.realm,
            targetFunction: call[1] ?? '',
            heuristic: 'text scan of the realm source',
          });
          call = callPattern.exec(fn.body);
        }
      }
    }
  }
  return edges;
}

function errorInfo(error: unknown): { message: string; code: string } {
  if (error instanceof OnyxRpcError) {
    return {
      message: error.message,
      code: error.code === RPC_CODE_EXEC_DISABLED ? 'RPC_CODE_EXEC_DISABLED' : error.code,
    };
  }
  return { message: (error as Error)?.message ?? 'the realm could not be read', code: 'RPC_QUERY_FAILED' };
}

/**
 * Scan a realm: exported functions, the exact source of every file with its
 * SHA-256, and the crossing matrix heuristic.
 */
export async function scanRealm(rpc: OnyxRpc, path: string): Promise<RealmScan> {
  const trimmed = path.trim();
  const empty: RealmScan = {
    path: trimmed,
    ok: false,
    error: '',
    code: '',
    functions: [],
    files: [],
    edges: [],
  };

  if (!isRealmPath(trimmed)) {
    return {
      ...empty,
      error: 'a realm path looks like gno.land/r/<namespace>/<name>',
      code: 'BAD_REALM_PATH',
    };
  }

  let functionPayload: unknown = null;
  let functionError = '';
  let functionCode = '';
  try {
    const { text } = await rpc.abciQuery('vm/qfuncs', trimmed);
    functionPayload = JSON.parse(text) as unknown;
  } catch (error) {
    const info = errorInfo(error);
    functionError = info.message;
    functionCode = info.code;
  }

  let listText = '';
  try {
    const { text } = await rpc.abciQuery('vm/qfile', trimmed);
    listText = text;
  } catch (error) {
    const info = errorInfo(error);
    return { ...empty, error: info.message, code: info.code };
  }

  const names = parseFileList(listText);
  const files: RealmFile[] = [];
  for (const name of names) {
    const filePath = `${trimmed}/${name}`;
    try {
      const { text } = await rpc.abciQuery('vm/qfile', filePath);
      files.push({
        name,
        path: filePath,
        sha256: sha256Hex(text),
        bytes: Buffer.byteLength(text, 'utf8'),
        source: text,
      });
    } catch (error) {
      const info = errorInfo(error);
      return { ...empty, error: `${name}: ${info.message}`, code: info.code };
    }
  }

  const functions = parseFunctionSignatures(functionPayload);
  const edges = buildCrossingMatrix(files.map((file) => ({ name: file.name, source: file.source })));

  return {
    path: trimmed,
    ok: functionError === '',
    error: functionError,
    code: functionCode,
    functions,
    files,
    edges,
  };
}
