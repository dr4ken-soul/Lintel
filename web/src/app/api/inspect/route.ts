import { NextResponse } from 'next/server';
import { z } from 'zod';
import { OnyxRpc, OnyxRpcError, RPC_CODE_EXEC_DISABLED } from '@/lib/gno/client';
import { loadDeploymentPlan } from '@/lib/deployment';
import { buildSimulateCheckExpression } from '@/lib/realm-calls';
import { parseAmount, parseAuditRows, parseLiveNumericAmount } from '@/lib/onyx/live';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const InspectRequest = z.object({
  action: z.string().min(1).max(120),
  recipient: z.string().min(1).max(200),
  amount: z.string().min(1).max(120),
  /**
   * The clause under test.
   *
   * The realm evaluates every enabled clause of the statute, so the clause id
   * is not part of the SimulateCheck call: it only names the row the caller
   * is most interested in.
   */
  agentAddr: z.string().min(1).max(200),
  statuteId: z.string().max(120).optional(),
});

interface AuditRow {
  clause: string;
  verdict: 'ALLOWED' | 'HALTED';
  code: string;
  reason: string;
}

/**
 * POST /api/inspect.
 *
 * Runs the realm's own SimulateCheck over the public RPC and returns the
 * audit rows it printed. The expression uses the realm signature
 * SimulateCheck(targetRealm, agentAddr, funcName, recipient, amount,
 * vaultBalanceBefore), and every user supplied string is escaped as a Gno
 * string literal.
 *
 * A node that refuses code execution is reported as such, never as a pass.
 * A payload the realm did not produce is reported as such, never as a
 * fabricated verdict.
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

  const { action, recipient, amount: amountText, agentAddr } = parsed.data;
  const amount = parseAmount(amountText);
  if (amount === null) {
    return NextResponse.json(
      { error: 'the amount must be a whole number of ugnot, optionally written as 1000ugnot', code: 'BAD_REQUEST' },
      { status: 400 },
    );
  }

  const plan = loadDeploymentPlan();
  const policyPackage = plan.policyPackage;
  const treasuryPackage = plan.treasuryPackage;
  if (!policyPackage || !treasuryPackage) {
    return NextResponse.json(
      {
        error: 'this deployment carries no package paths: the deployment manifest was not readable here',
        code: 'NO_DEPLOYMENT',
      },
      { status: 503 },
    );
  }

  const rpc = new OnyxRpc({
    rpcUrl: plan.rpcUrl,
    rpcUrls: plan.rpcUrls,
    chainId: plan.chainId,
  });

  let vaultBalanceBefore: number;
  try {
    const totalPayload = await rpc.qeval(treasuryPackage, 'Total()');
    const total = parseLiveNumericAmount(totalPayload);
    if (total === null || total < 0) {
      return NextResponse.json(
        { error: 'the treasury realm returned no usable live balance', code: 'MISSING_BALANCE' },
        { status: 502 },
      );
    }
    vaultBalanceBefore = total;
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message, code: 'MISSING_BALANCE' },
      { status: 502 },
    );
  }

  const expression = buildSimulateCheckExpression(
    treasuryPackage,
    agentAddr,
    action,
    recipient,
    amount,
    vaultBalanceBefore,
  );

  try {
    const payload = await rpc.qeval(policyPackage, expression);
    const rows = parseAuditRows(payload);
    if (rows.length === 0) {
      return NextResponse.json(
        { error: 'the realm returned a payload that is not an audit row', code: 'BAD_MODEL_OUTPUT' },
        { status: 502 },
      );
    }

    const halting = rows.find((row) => row.result === 'HALTED');
    const decided = halting ?? rows[0];
    if (!decided) {
      return NextResponse.json(
        { error: 'the realm returned no audit row', code: 'BAD_MODEL_OUTPUT' },
        { status: 502 },
      );
    }
    const result: AuditRow = {
      clause: decided.clause,
      verdict: decided.result,
      code: decided.code,
      reason: decided.reason,
    };

    return NextResponse.json({
      ok: true,
      result,
      rows: rows.map((row) => ({
        clause: row.clause,
        kind: row.kind,
        verdict: row.result,
        code: row.code,
        reason: row.reason,
      })),
      blockHeight: await readBlockHeight(rpc),
    });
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

/** The height the node is serving, or null when it did not report one. */
async function readBlockHeight(rpc: OnyxRpc): Promise<number | null> {
  try {
    const status = await rpc.status();
    const rawHeight = status.sync_info?.latest_block_height;
    if (rawHeight === undefined || rawHeight === '') return null;
    const height = Number(rawHeight);
    return Number.isFinite(height) ? height : null;
  } catch {
    return null;
  }
}
