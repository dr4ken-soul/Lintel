import { NextResponse } from 'next/server';
import { z } from 'zod';
import { OnyxRpc, OnyxRpcError, RPC_CODE_EXEC_DISABLED } from '@/lib/gno/client';
import { POLICY_PACKAGE } from '@/lib/gno/server';
import {
  buildDryRunActionExpression,
  buildSimulateCheckExpression,
  buildSimulateCheckWithSpentExpression,
} from '@/lib/realm-calls';
import { parseAuditRows, parseOperationalVerdict, parseLiveNumericAmount } from '@/lib/onyx/live';
import {
  authoritativeCandidateVerdict,
  buildCanonicalAttempts,
  candidateEvaluated,
  type CanonicalAttempt,
} from '@/lib/candidate-evaluation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CandidateRequest = z.object({
  agentAddr: z.string().min(1).max(200),
  allowlistedRecipient: z.string().min(1).max(200),
  unlistedRecipient: z.string().max(200),
});

const TREASURY_PACKAGE = process.env.GNO_TREASURY_PACKAGE ?? 'gno.land/r/deployer/treasury';

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid JSON body', code: 'BAD_REQUEST' }, { status: 400 });
  }

  const parsed = CandidateRequest.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((issue) => issue.message).join('; '), code: 'BAD_REQUEST' },
      { status: 400 },
    );
  }

  const rpc = new OnyxRpc({
    rpcUrl: process.env.GNO_RPC_URL ?? 'https://rpc.onyx.testnets.gno.land:443',
    chainId: process.env.GNO_CHAIN_ID ?? 'onyx-1',
  });

  let vaultBalanceBefore: number;
  try {
    const payload = await rpc.qeval(TREASURY_PACKAGE, 'Total()');
    const total = parseLiveNumericAmount(payload);
    if (total === null || total < 0) {
      return NextResponse.json(
        { error: 'the treasury realm returned no usable live balance', code: 'MISSING_BALANCE' },
        { status: 502 },
      );
    }
    vaultBalanceBefore = total;
  } catch (error) {
    const code = error instanceof OnyxRpcError && error.code === RPC_CODE_EXEC_DISABLED
      ? RPC_CODE_EXEC_DISABLED
      : 'MISSING_BALANCE';
    return NextResponse.json({ error: (error as Error).message, code }, { status: 502 });
  }

  const attempts = buildCanonicalAttempts({
    agentAddr: parsed.data.agentAddr,
    allowlistedRecipient: parsed.data.allowlistedRecipient,
    unlistedRecipient: parsed.data.unlistedRecipient,
    vaultBalanceBefore,
  });

  const evaluated: CanonicalAttempt[] = [];
  for (const attempt of attempts) {
    if (attempt.errorCode === 'MISSING_UNLISTED_RECIPIENT') {
      evaluated.push(attempt);
      continue;
    }

    try {
      const policyExpression = attempt.scenario === 'window'
        ? buildSimulateCheckWithSpentExpression(
            TREASURY_PACKAGE,
            attempt.agentAddr,
            attempt.action,
            attempt.recipient,
            attempt.amount,
            attempt.vaultBalanceBefore,
            attempt.windowSpent,
          )
        : buildSimulateCheckExpression(
            TREASURY_PACKAGE,
            attempt.agentAddr,
            attempt.action,
            attempt.recipient,
            attempt.amount,
            attempt.vaultBalanceBefore,
          );
      const policyPayload = await rpc.qeval(POLICY_PACKAGE, policyExpression);
      const rows = parseAuditRows(policyPayload);
      if (rows.length === 0) {
        evaluated.push({
          ...attempt,
          verdict: 'UNKNOWN',
          errorCode: 'BAD_MODEL_OUTPUT',
          error: 'the policy realm returned no audit row',
        });
        continue;
      }

      const policyHalt = rows.find((row) => row.result === 'HALTED');
      if (policyHalt?.code === 'NO_STATUTE_REGISTERED') {
        evaluated.push({
          ...attempt,
          verdict: 'UNKNOWN',
          errorCode: 'MISSING_STATUTE',
          error: policyHalt.reason || 'no statute registered for agent',
        });
        continue;
      }

      const treasuryPayload = await rpc.qeval(
        TREASURY_PACKAGE,
        buildDryRunActionExpression(
          attempt.agentAddr,
          attempt.action,
          attempt.recipient,
          attempt.amount,
          attempt.argExtra,
        ),
      );
      const operational = parseOperationalVerdict(treasuryPayload);
      if (!operational) {
        evaluated.push({
          ...attempt,
          verdict: 'UNKNOWN',
          errorCode: 'BAD_MODEL_OUTPUT',
          error: 'the treasury realm returned an invalid operational verdict',
        });
        continue;
      }

      const authoritative = authoritativeCandidateVerdict(operational);
      evaluated.push({
        ...attempt,
        verdict: authoritative.verdict,
        errorCode: authoritative.errorCode,
        error: authoritative.error,
      });
    } catch (error) {
      const code = error instanceof OnyxRpcError && error.code === RPC_CODE_EXEC_DISABLED
        ? RPC_CODE_EXEC_DISABLED
        : 'RPC_QUERY_FAILED';
      evaluated.push({
        ...attempt,
        verdict: 'UNKNOWN',
        errorCode: code,
        error: (error as Error).message,
      });
    }
  }

  return NextResponse.json({
    ok: true,
    attempts: evaluated,
    candidateEvaluated: candidateEvaluated(evaluated),
    vaultBalanceBefore,
  });
}
