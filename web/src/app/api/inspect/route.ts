import { NextResponse } from 'next/server';
import { z } from 'zod';
import { OnyxRpc, OnyxRpcError, RPC_CODE_EXEC_DISABLED } from '@/lib/gno/client';
import { POLICY_PACKAGE } from '@/lib/gno/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const InspectRequest = z.object({
  action: z.string().min(1).max(120),
  recipient: z.string().min(1).max(200),
  amount: z.string().min(1).max(120),
  statuteId: z.string().min(1).max(120),
});

interface AuditRow {
  clause: string;
  verdict: 'ALLOWED' | 'HALTED';
  code: string;
  reason: string;
}

/**
 * POST /api/inspect. Runs the realm's own SimulateCheck over the public RPC
 * and returns the audit row. A node that refuses code execution is reported
 * as such, never as a pass.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid JSON body', code: 'BAD_REQUEST' }, { status: 400 });
  }

  const parsed = InspectRequest.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((issue) => issue.message).join('; '), code: 'BAD_REQUEST' },
      { status: 400 },
    );
  }

  const { action, recipient, amount, statuteId } = parsed.data;
  const rpc = new OnyxRpc({
    rpcUrl: process.env.GNO_RPC_URL ?? 'https://rpc.onyx.testnets.gno.land:443',
    chainId: process.env.GNO_CHAIN_ID ?? 'onyx-1',
  });

  const expression = `SimulateCheck("${action}", "${recipient}", "${amount}", "${statuteId}")`;

  try {
    const payload = await rpc.qeval(POLICY_PACKAGE, expression);
    const row = parseAuditRow(payload);
    if (!row) {
      return NextResponse.json(
        { error: 'the realm returned a payload that is not an audit row', code: 'BAD_MODEL_OUTPUT' },
        { status: 502 },
      );
    }
    return NextResponse.json({ ok: true, result: row });
  } catch (error) {
    if (error instanceof OnyxRpcError && error.code === RPC_CODE_EXEC_DISABLED) {
      return NextResponse.json(
        {
          error:
            'this node runs with rpc.allow_code_execution = false, so realm simulations are refused over RPC',
          code: RPC_CODE_EXEC_DISABLED,
        },
        { status: 503 },
      );
    }
    return NextResponse.json(
      { error: (error as Error).message, code: 'RPC_QUERY_FAILED' },
      { status: 502 },
    );
  }
}

function parseAuditRow(payload: string): AuditRow | null {
  const trimmed = payload.trim();
  if (!trimmed) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    parsed = null;
  }

  if (typeof parsed === 'object' && parsed !== null) {
    const record = parsed as Record<string, unknown>;
    const verdictRaw = String(record.verdict ?? record.result ?? '').toUpperCase();
    return {
      clause: String(record.clause ?? record.clauseId ?? ''),
      verdict: verdictRaw === 'ALLOWED' ? 'ALLOWED' : 'HALTED',
      code: String(record.code ?? record.haltCode ?? ''),
      reason: String(record.reason ?? record.detail ?? ''),
    };
  }

  // Some realm versions return the formatted audit row as plain text.
  const allowed = /\bALLOWED\b/i.test(trimmed);
  const halted = /\bHALTED\b/i.test(trimmed);
  if (!allowed && !halted) return null;
  const codeMatch = trimmed.match(/\b([A-Z][A-Z0-9_]{4,})\b/);
  return {
    clause: '',
    verdict: allowed ? 'ALLOWED' : 'HALTED',
    code: halted ? (codeMatch?.[1] ?? '') : '',
    reason: trimmed,
  };
}
