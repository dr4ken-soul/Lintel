/**
 * Live realm reads and crossing simulations.
 *
 * Every value returned here comes from the node. When the node refuses a
 * query (for example a node started with rpc.allow_code_execution = false),
 * the refusal is reported instead of being replaced by a plausible number.
 */

import { OnyxRpc, OnyxRpcError, RPC_CODE_EXEC_DISABLED } from '../gno/client';

/** One audit row produced by the policy realm's SimulateCheck. */
export interface AuditRow {
  clause: string;
  kind: string;
  result: 'ALLOWED' | 'HALTED';
  code: string;
  reason: string;
}

/** One verdict produced by the treasury realm's DryRunAction. */
export interface OperationalVerdict {
  clause: string;
  kind: string;
  allowed: boolean;
  code: string;
  reason: string;
}

export interface CrossingVerdict {
  verdict: 'ALLOWED' | 'HALTED' | 'UNKNOWN';
  clause: string;
  /** The halt code the realm returned, empty when nothing refused. */
  code: string;
  reason: string;
  rows: AuditRow[];
  operational: OperationalVerdict[];
  /** Why a query could not be read, empty when every query answered. */
  error: string;
  /** The machine readable error code, empty when every query answered. */
  errorCode: string;
}

export interface NodeStatus {
  state: 'live' | 'offline';
  chainId: string;
  /** The node height, or undefined when the node did not report one. */
  blockHeight: number | undefined;
  message: string;
}

/**
 * The realm counters.
 *
 * Every field is null when the node did not report it. A counter that was
 * never read is unknown, never zero.
 */
export interface LiveStats {
  checks: number | null;
  allowed: number | null;
  halted: number | null;
  breakerTripped: boolean | null;
  windowSeconds: number | null;
}

export interface LivePolicy {
  /** The counters, or null when the stats query did not answer. */
  stats: LiveStats | null;
  statutes: { id: string; kind: string; param: string; enabled: boolean }[];
  receipts: {
    id: string;
    action: string;
    amount: string;
    recipient: string;
    verdict: 'ALLOWED' | 'HALTED';
    clause: string;
    reason: string;
    /** The block height of the receipt, or undefined when the realm reported none. */
    height: number | undefined;
  }[];
}

export interface LiveRealm {
  node: NodeStatus;
  policy: LivePolicy | null;
  treasuryTotal: number | null;
  errors: string[];
  codeExecutionDisabled: boolean;
}

function rpcErrorInfo(error: unknown): { message: string; code: string } {
  if (error instanceof OnyxRpcError) {
    return {
      message: error.message,
      code: error.code === RPC_CODE_EXEC_DISABLED ? 'RPC_CODE_EXEC_DISABLED' : error.code,
    };
  }
  return {
    message: (error as Error)?.message ?? 'the realm could not be read',
    code: 'RPC_QUERY_FAILED',
  };
}

function parseJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return null;
  }
}

function asString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  return '';
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/** Read a number the node reported, or null when it reported none. */
function asNumberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/** Read a number the node reported, or undefined when it reported none. */
function asNumberOrUndefined(value: unknown): number | undefined {
  const parsed = asNumberOrNull(value);
  return parsed === null ? undefined : parsed;
}

/** Read a boolean the node reported, or null when it reported none. */
function asBooleanOrNull(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1' || normalized === 'enabled') return true;
    if (normalized === 'false' || normalized === '0' || normalized === 'disabled') return false;
  }
  return null;
}

function asBoolean(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1' || normalized === 'enabled') return true;
    if (normalized === 'false' || normalized === '0' || normalized === 'disabled') return false;
  }
  return fallback;
}

/** Parse an amount the way the realm does: an integer, optionally ugnot. */
export function parseAmount(text: string): number | null {
  const trimmed = text.trim().replace(/ugnot$/i, '').trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

/** Escape a string for a Gno string literal in a qeval expression. */
export function gnoString(text: string): string {
  return `"${text
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')}"`;
}

/**
 * Parse the audit rows the policy realm returns from SimulateCheck.
 *
 * The rows are pipe separated key=value pairs. The parser scans for the
 * rows inside the payload so it does not depend on the exact container the
 * node prints them in.
 */
export function parseAuditRows(payload: string): AuditRow[] {
  // Every audit row starts with clause=. The rows are cut out of the payload
  // first, so a reason that contains a space cannot swallow the next row.
  const starts: number[] = [];
  const marker = /clause=/g;
  let markerMatch = marker.exec(payload);
  while (markerMatch) {
    starts.push(markerMatch.index);
    markerMatch = marker.exec(payload);
  }

  const rows: AuditRow[] = [];
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index] ?? 0;
    const end = starts[index + 1] ?? payload.length;
    const row = payload.slice(start, end);
    const field = (name: string): string => {
      const match = new RegExp(`${name}=([^|]*)`).exec(row);
      // The row may sit inside a printed container, so the closing bracket of
      // that container is trimmed off the last field.
      return (match?.[1] ?? '').trim().replace(/[\]\"']+$/, '').trim();
    };
    const result = field('result').toUpperCase();
    if (result !== 'ALLOWED' && result !== 'HALTED') continue;
    rows.push({
      clause: field('clause'),
      kind: field('kind'),
      result,
      code: field('code'),
      reason: field('reason'),
    });
  }
  return rows;
}

/** Parse the JSON document the treasury realm returns from DryRunAction. */
export function parseOperationalVerdicts(payload: string): OperationalVerdict[] {
  const parsed = parseJson(payload) as { verdicts?: unknown } | null;
  if (!parsed || !Array.isArray(parsed.verdicts)) return [];
  return parsed.verdicts
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
    .map((entry) => ({
      clause: asString(entry.clause),
      kind: asString(entry.kind),
      allowed: asBoolean(entry.allowed, false),
      code: asString(entry.code),
      reason: asString(entry.reason),
    }));
}

/** Build the qeval expression for the policy realm's SimulateCheck. */
export function buildSimulateExpression(action: string, recipient: string, amount: number): string {
  return `SimulateCheck(${gnoString(action)},${gnoString(recipient)},${amount})`;
}

/** Build the qeval expression for the treasury realm's DryRunAction. */
export function buildDryRunExpression(action: string, recipient: string, amount: number): string {
  return `DryRunAction(${gnoString(action)},${gnoString(recipient)},${amount})`;
}

/**
 * Simulate a crossing against both realms.
 *
 * The statute verdict comes from the policy realm, the operational verdict
 * from the treasury realm. If either query is refused, that refusal is
 * reported and the verdict stays UNKNOWN: nothing is assumed.
 */
export async function simulateCrossing(
  rpc: OnyxRpc,
  policyPackage: string,
  treasuryPackage: string,
  action: string,
  recipient: string,
  amount: number,
): Promise<CrossingVerdict> {
  const empty: CrossingVerdict = {
    verdict: 'UNKNOWN',
    clause: '',
    code: '',
    reason: '',
    rows: [],
    operational: [],
    error: '',
    errorCode: '',
  };

  let rows: AuditRow[] = [];
  let statuteError = '';
  let statuteCode = '';
  try {
    const payload = await rpc.qeval(policyPackage, buildSimulateExpression(action, recipient, amount));
    rows = parseAuditRows(payload);
    if (rows.length === 0) {
      statuteError = 'the policy realm returned no audit row for this crossing';
      statuteCode = 'BAD_MODEL_OUTPUT';
    }
  } catch (error) {
    const info = rpcErrorInfo(error);
    statuteError = info.message;
    statuteCode = info.code;
  }

  let operational: OperationalVerdict[] = [];
  let operationalError = '';
  try {
    const payload = await rpc.qeval(
      treasuryPackage,
      buildDryRunExpression(action, recipient, amount),
    );
    operational = parseOperationalVerdicts(payload);
  } catch (error) {
    const info = rpcErrorInfo(error);
    operationalError = info.message;
  }

  const refusal = rows.find((row) => row.result === 'HALTED');
  const errors = [statuteError, operationalError].filter(Boolean);

  if (statuteError && rows.length === 0) {
    return {
      ...empty,
      rows,
      operational,
      error: errors.join(' · '),
      errorCode: statuteCode,
    };
  }

  // The statute verdict comes from the policy realm only. The vault realm's
  // operational rules are reported next to it, never folded into it: the two
  // realms judge different things and their counters do not reconcile.
  const verdict: CrossingVerdict['verdict'] = refusal
    ? 'HALTED'
    : rows.length > 0
      ? 'ALLOWED'
      : 'UNKNOWN';

  return {
    verdict,
    clause: refusal?.clause ?? '',
    code: refusal?.code ?? '',
    reason:
      refusal?.reason ?? (verdict === 'ALLOWED' ? 'every evaluated clause permitted the crossing' : ''),
    rows,
    operational,
    error: errors.join(' · '),
    errorCode: statuteCode,
  };
}

/** Read the node status. */
export async function readNodeStatus(rpc: OnyxRpc): Promise<NodeStatus> {
  try {
    const status = await rpc.status();
    const rawHeight = status.sync_info?.latest_block_height;
    const height = rawHeight === undefined || rawHeight === '' ? null : Number(rawHeight);
    return {
      state: 'live',
      chainId: status.node_info?.network ?? '',
      blockHeight: height !== null && Number.isFinite(height) ? height : undefined,
      message: 'node reachable',
    };
  } catch (error) {
    const info = rpcErrorInfo(error);
    return { state: 'offline', chainId: '', blockHeight: undefined, message: info.message };
  }
}

/**
 * Report whether the node refuses code execution over RPC.
 *
 * The check is a real query: when the node refuses, the error names
 * rpc.allow_code_execution = false. Nothing is assumed.
 */
export async function detectCodeExecutionDisabled(
  rpc: OnyxRpc,
  packagePath: string,
): Promise<boolean> {
  try {
    await rpc.qeval(packagePath, 'GetStatsJSON()');
    return false;
  } catch (error) {
    const info = rpcErrorInfo(error);
    return info.code === RPC_CODE_EXEC_DISABLED;
  }
}

/** Read the policy realm: counters, the statute and the crossing ledger. */
export async function readPolicyRealm(rpc: OnyxRpc, policyPackage: string): Promise<LivePolicy | null> {
  const [statsText, statuteText, receiptText] = await Promise.all([
    rpc.qeval(policyPackage, 'GetStatsJSON()'),
    rpc.qeval(policyPackage, 'GetStatuteJSON()'),
    rpc.qeval(policyPackage, 'GetReceiptsJSON()'),
  ]);

  const statsJson = parseJson(statsText) as Record<string, unknown> | null;
  const statuteJson = parseJson(statuteText) as { clauses?: unknown } | null;
  const receiptJson = parseJson(receiptText) as { receipts?: unknown } | null;

  const clauses = Array.isArray(statuteJson?.clauses) ? statuteJson.clauses : [];
  const receipts = Array.isArray(receiptJson?.receipts) ? receiptJson.receipts : [];

  return {
    stats: statsJson
      ? {
          checks: asNumberOrNull(statsJson.checks),
          allowed: asNumberOrNull(statsJson.allowed),
          halted: asNumberOrNull(statsJson.halted),
          breakerTripped: asBooleanOrNull(statsJson.breakerTripped),
          windowSeconds: asNumberOrNull(statsJson.windowSeconds),
        }
      : null,
    statutes: clauses
      .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
      .map((entry) => ({
        id: asString(entry.id),
        kind: asString(entry.kind),
        param: asString(entry.param),
        // A clause the realm did not report as enabled is not shown as armed.
        enabled: asBoolean(entry.enabled) ?? false,
      })),
    receipts: receipts
      .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
      .map((entry) => {
        const raw = asString(entry.verdict).toUpperCase();
        return {
          id: asString(entry.id),
          action: asString(entry.action),
          amount: asString(entry.amount),
          recipient: asString(entry.recipient),
          verdict: raw === 'ALLOWED' ? ('ALLOWED' as const) : ('HALTED' as const),
          clause: asString(entry.clause),
          reason: asString(entry.reason),
          height: asNumberOrUndefined(entry.height),
        };
      }),
  };
}

export interface TreasuryTelemetry {
  /** Balance reported by the vault realm's own Total(). */
  totalUgnot: number | null;
  /** Operational policy counters read from the vault realm's Render() output. */
  deposits: number | null;
  payouts: number | null;
  availableUgnot: string;
  reserveUgnot: string;
  maxSingleOutflow: string;
  reserveFloor: string;
  allowedCallers: string[];
  blockedFunctions: string[];
  error: string;
}

/**
 * Parse the vault realm's rendered page.
 *
 * The treasury realm has no JSON getter for its operational policy, so the
 * rendered page is the only place those numbers exist. Every field is read
 * verbatim from the render output; a field the render does not carry stays
 * empty instead of being guessed.
 */
export function parseTreasuryRender(payload: string): Omit<TreasuryTelemetry, 'totalUgnot' | 'error'> {
  const pick = (label: string): string => {
    const match = new RegExp(`^- ${label}: (.*)$`, 'm').exec(payload);
    return match?.[1]?.trim() ?? '';
  };
  const pickNumber = (label: string): number | null => {
    const raw = pick(label);
    if (!/^\d+$/.test(raw)) return null;
    return Number(raw);
  };
  const pickList = (label: string): string[] => {
    const raw = pick(label);
    if (!raw) return [];
    return raw
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  };
  return {
    deposits: pickNumber('deposits'),
    payouts: pickNumber('payouts'),
    availableUgnot: pick('available'),
    reserveUgnot: pick('reserve'),
    maxSingleOutflow: pick('max single outflow'),
    reserveFloor: pick('reserve floor'),
    allowedCallers: pickList('allowed callers'),
    blockedFunctions: pickList('blocked functions'),
  };
}

/** Read the treasury balance in ugnot through the realm's own Total(). */
export async function readTreasuryTotal(rpc: OnyxRpc, treasuryPackage: string): Promise<number | null> {
  try {
    const payload = await rpc.qeval(treasuryPackage, 'Total()');
    const trimmed = payload.trim();
    const value = Number(trimmed);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/** Read the vault realm's own telemetry: balance plus operational policy. */
export async function readTreasuryTelemetry(
  rpc: OnyxRpc,
  treasuryPackage: string,
): Promise<TreasuryTelemetry> {
  const totalUgnot = await readTreasuryTotal(rpc, treasuryPackage);
  let error = totalUgnot === null ? 'the vault balance could not be read' : '';
  try {
    const rendered = await rpc.qrender(treasuryPackage, '');
    const parsed = parseTreasuryRender(rendered);
    return { totalUgnot, ...parsed, error };
  } catch (renderError) {
    const info = rpcErrorInfo(renderError);
    return {
      totalUgnot,
      deposits: null,
      payouts: null,
      availableUgnot: '',
      reserveUgnot: '',
      maxSingleOutflow: '',
      reserveFloor: '',
      allowedCallers: [],
      blockedFunctions: [],
      error: error ? `${error} · ${info.message}` : info.message,
    };
  }
}

/** Read everything the interior routes show, with honest error states. */
export async function readLiveRealm(
  rpc: OnyxRpc,
  policyPackage: string,
  treasuryPackage: string,
): Promise<LiveRealm> {
  const node = await readNodeStatus(rpc);
  const errors: string[] = [];
  let codeExecutionDisabled = false;

  let policy: LivePolicy | null = null;
  try {
    policy = await readPolicyRealm(rpc, policyPackage);
  } catch (error) {
    const info = rpcErrorInfo(error);
    errors.push(`policy realm: ${info.message}`);
    if (info.code === RPC_CODE_EXEC_DISABLED) codeExecutionDisabled = true;
  }

  const treasuryTotal = await readTreasuryTotal(rpc, treasuryPackage);
  if (treasuryTotal === null && !codeExecutionDisabled) {
    errors.push('treasury realm: the balance could not be read');
  }

  return { node, policy, treasuryTotal, errors, codeExecutionDisabled };
}
