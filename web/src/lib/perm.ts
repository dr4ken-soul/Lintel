/**
 * Statute permalink codec — version 1.
 *
 * A statute permalink is the base64url encoding of a canonical JSON
 * document. The document is deliberately explicit: everything the sheet
 * shows (rule, predicate, params) travels with the link, so a permalink
 * renders identically without a network.
 *
 *   {"v":1,"id":"...","kind":"...","rule":"...","predicate":"...","params":["..."]}
 *
 * Malformed tokens never throw at the call site: decodeStatutePermalink
 * returns a discriminated result so the route can render a halt sheet with
 * HTTP 200 instead of a 404 or a crash.
 */

export const STATUTE_PERMALINK_VERSION = 1;

export interface StatutePermalinkPayload {
  v: number;
  id: string;
  kind: string;
  rule: string;
  predicate: string;
  params: string[];
}

export type StatutePermalinkDecode =
  | { ok: true; payload: StatutePermalinkPayload }
  | { ok: false; reason: string };

const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

/** Base64url-encode a UTF-8 string (no padding). Works in node and browsers. */
export function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index] ?? 0);
  }
  const base64 =
    typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Decode a base64url token, or null when the token is not decodable. */
export function decodeBase64Url(token: string): string | null {
  if (!token || !BASE64URL_RE.test(token)) return null;
  try {
    const padded =
      token.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (token.length % 4)) % 4);
    const binary =
      typeof atob === 'function' ? atob(padded) : Buffer.from(padded, 'base64').toString('binary');
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Canonical JSON form of a payload: fixed key order, stable params. */
export function canonicalStatutePayload(payload: StatutePermalinkPayload): string {
  return JSON.stringify({
    v: payload.v,
    id: payload.id,
    kind: payload.kind,
    rule: payload.rule,
    predicate: payload.predicate,
    params: payload.params,
  });
}

/** Encode a statute payload as a permalink token (without the /s/ prefix). */
export function encodeStatutePermalink(payload: StatutePermalinkPayload): string {
  return encodeBase64Url(canonicalStatutePayload(payload));
}

/** Decode a permalink token. Never throws. */
export function decodeStatutePermalink(token: string): StatutePermalinkDecode {
  const json = decodeBase64Url(token);
  if (json === null) return { ok: false, reason: 'the token is not valid base64url' };

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, reason: 'the token does not decode to JSON' };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: 'the decoded document is not an object' };
  }

  const record = parsed as Record<string, unknown>;
  if (record.v !== STATUTE_PERMALINK_VERSION) {
    return { ok: false, reason: `unsupported permalink version ${String(record.v)}` };
  }
  if (typeof record.id !== 'string' || record.id.length === 0) {
    return { ok: false, reason: 'the document has no statute id' };
  }
  if (typeof record.kind !== 'string' || record.kind.length === 0) {
    return { ok: false, reason: 'the document has no clause kind' };
  }
  if (typeof record.rule !== 'string') {
    return { ok: false, reason: 'the document has no rule' };
  }
  if (typeof record.predicate !== 'string') {
    return { ok: false, reason: 'the document has no predicate' };
  }
  if (!Array.isArray(record.params) || record.params.some((value) => typeof value !== 'string')) {
    return { ok: false, reason: 'the document has no parameter list' };
  }

  return {
    ok: true,
    payload: {
      v: STATUTE_PERMALINK_VERSION,
      id: record.id,
      kind: record.kind,
      rule: record.rule,
      predicate: record.predicate,
      params: record.params as string[],
    },
  };
}
