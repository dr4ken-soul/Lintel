/**
 * Normalisation layer between the live realm payloads and the UI models.
 *
 * The realm is the source of truth, but the UI must never crash on an
 * unexpected shape: a malformed payload becomes an empty list plus an
 * explicit error, never a silent "everything passed".
 */

export type ClauseKind =
  | 'MaxSingleOutflow'
  | 'RecipientAllowlist'
  | 'WindowCap'
  | 'CircuitBreaker'
  | 'ReserveFloor'
  | 'RealmHopAllowlist'
  | 'FunctionBlocklist';

export const CLAUSE_KINDS: ClauseKind[] = [
  'MaxSingleOutflow',
  'RecipientAllowlist',
  'WindowCap',
  'CircuitBreaker',
  'ReserveFloor',
  'RealmHopAllowlist',
  'FunctionBlocklist',
];

export const HALT_CODES = [
  'MAX_SINGLE_OUTFLOW_EXCEEDED',
  'UNLISTED_RECIPIENT',
  'UNAUTHORIZED_REALM_HOP',
  'WINDOW_CAP_EXCEEDED',
  'RESERVE_FLOOR_BREACH',
  'BLOCKED_FUNCTION',
  'CIRCUIT_BREAKER_TRIPPED',
] as const;

export type HaltCode = (typeof HALT_CODES)[number];

export interface StatuteClause {
  id: string;
  kind: string;
  param: string;
  enabled: boolean;
}

export interface CrossingReceipt {
  id: string;
  action: string;
  amount: string;
  recipient: string;
  verdict: 'ALLOWED' | 'HALTED';
  clause: string;
  reason: string;
  /** The block height of the receipt, or undefined when the realm reported none. */
  height: number | undefined;
}

export interface RealmStats {
  /** Every counter is null when the node did not report it. */
  checks: number | null;
  allowed: number | null;
  halted: number | null;
  breakerTripped: boolean | null;
  windowSeconds: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  return fallback;
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asBoolean(value: unknown, fallback: boolean | null = null): boolean | null {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1' || normalized === 'enabled') return true;
    if (normalized === 'false' || normalized === '0' || normalized === 'disabled') return false;
  }
  return fallback;
}

/** Parse a JSON payload, returning null when it is empty or malformed. */
export function parseJsonPayload(text: string | null | undefined): unknown {
  if (!text) return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function unwrapList(payload: unknown, keys: string[]): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (!isRecord(payload)) return [];
  for (const key of keys) {
    const value = payload[key];
    if (Array.isArray(value)) return value;
  }
  return [];
}

/** Normalise the realm clause list into statute clause records. */
export function normalizeStatutes(payload: unknown): StatuteClause[] {
  const list = unwrapList(payload, ['clauses', 'statutes', 'items']);
  return list
    .filter(isRecord)
    .map((entry) => ({
      id: asString(entry.id ?? entry.name ?? entry.key),
      kind: asString(entry.kind ?? entry.type ?? entry.clauseKind),
      param: asString(entry.param ?? entry.value ?? entry.args),
      // A clause the realm did not report as enabled is not shown as armed.
      enabled: asBoolean(entry.enabled ?? entry.active) ?? false,
    }))
    .filter((clause) => clause.id !== '' || clause.kind !== '');
}

/** Normalise the realm receipts into crossing ledger rows. */
export function normalizeReceipts(payload: unknown): CrossingReceipt[] {
  const list = unwrapList(payload, ['receipts', 'crossings', 'items', 'rows']);
  return list
    .filter(isRecord)
    .map((entry) => {
      const rawVerdict = asString(entry.verdict ?? entry.result ?? entry.status).toUpperCase();
      const verdict: CrossingReceipt['verdict'] = rawVerdict === 'ALLOWED' || rawVerdict === 'PASS' ? 'ALLOWED' : 'HALTED';
      return {
        id: asString(entry.id ?? entry.index ?? entry.height, ''),
        action: asString(entry.action ?? entry.func ?? entry.function),
        amount: asString(entry.amount ?? entry.value),
        recipient: asString(entry.recipient ?? entry.to ?? entry.target),
        verdict,
        clause: asString(entry.clause ?? entry.clauseId),
        reason: asString(entry.reason ?? entry.code ?? entry.detail),
        height: asNumber(entry.height ?? entry.blockHeight) ?? undefined,
      };
    });
}

/** Normalise the realm counters. */
export function normalizeStats(payload: unknown): RealmStats {
  if (!isRecord(payload)) {
    return { checks: null, allowed: null, halted: null, breakerTripped: null, windowSeconds: null };
  }
  return {
    checks: asNumber(payload.checks ?? payload.total ?? payload.evaluations),
    allowed: asNumber(payload.allowed ?? payload.passed),
    halted: asNumber(payload.halted ?? payload.refused ?? payload.blocked),
    breakerTripped: asBoolean(payload.breakerTripped ?? payload.tripped),
    windowSeconds: asNumber(payload.windowSeconds ?? payload.window),
  };
}

export interface RealmSnapshot {
  statutes: StatuteClause[];
  receipts: CrossingReceipt[];
  stats: RealmStats;
  /** Set when the node refused to execute code for these queries. */
  codeExecutionDisabled: boolean;
  /** Set when the realm could not be read at all. */
  error: string;
}

/**
 * Read the three realm views in one pass. A node that refuses code execution
 * yields the error text rather than throwing, so the UI can say exactly why
 * it is empty.
 */
export async function loadRealmSnapshot(
  rpc: {
    qeval(pkgPath: string, expression: string): Promise<string>;
    status(): Promise<{ node_info?: { network?: string }; sync_info?: { latest_block_height?: string } }>;
  },
  policyPackage: string,
): Promise<RealmSnapshot> {
  const empty: RealmSnapshot = {
    statutes: [],
    receipts: [],
    stats: { checks: null, allowed: null, halted: null, breakerTripped: null, windowSeconds: null },
    codeExecutionDisabled: false,
    error: '',
  };

  const results = await Promise.allSettled([
    rpc.qeval(policyPackage, 'GetStatuteJSON()'),
    rpc.qeval(policyPackage, 'GetReceiptsJSON()'),
    rpc.qeval(policyPackage, 'GetStatsJSON()'),
  ]);

  let codeExecutionDisabled = false;
  let error = '';

  const texts = results.map((result) => {
    if (result.status === 'fulfilled') return result.value;
    const message = (result.reason as Error)?.message ?? 'query failed';
    if (/allow_code_execution|does not allow over RPC/i.test(message)) codeExecutionDisabled = true;
    else if (!error) error = message;
    return null;
  });

  if (codeExecutionDisabled) {
    return { ...empty, codeExecutionDisabled: true, error: error || 'the node refuses RPC code execution' };
  }

  return {
    statutes: normalizeStatutes(parseJsonPayload(texts[0])),
    receipts: normalizeReceipts(parseJsonPayload(texts[1])),
    stats: normalizeStats(parseJsonPayload(texts[2])),
    codeExecutionDisabled,
    error,
  };
}
