'use server';

import { OnyxRpc, OnyxRpcError, RPC_CODE_EXEC_DISABLED } from '../gno/client';
import { loadDeploymentPlan } from '../deployment';
import { scanRealm, type RealmScan } from '../inspect/scan';
import { readTreasuryTotal, simulateCrossing, type CrossingVerdict } from './live';

/**
 * Server actions for the interior routes.
 *
 * The browser never talks to the node directly: the RPC calls happen here,
 * on the server, so the results the UI shows are the results the node
 * returned. Failures are returned as data, never as a fabricated success.
 */

function rpcFromPlan() {
  const plan = loadDeploymentPlan();
  return {
    plan,
    rpc: new OnyxRpc({
      rpcUrl: plan.rpcUrl,
      chainId: plan.chainId,
    }),
  };
}

export interface DryRunInput {
  agentAddr: string;
  action: string;
  recipient: string;
  amount: number;
  memo: string;
}

export interface DryRunResult {
  verdict: CrossingVerdict;
  /** The clause id the crossing would be filed under. */
  clauseId: string;
  memo: string;
}

/** Simulate a crossing against the live policy and treasury realms. */
export async function dryRunCrossing(input: DryRunInput): Promise<DryRunResult> {
  const { plan, rpc } = rpcFromPlan();
  const agentAddr = input.agentAddr.trim();
  if (!agentAddr) throw new Error('a dry-run needs the agent address');
  const vaultBalanceBefore = await readTreasuryTotal(rpc, plan.treasuryPackage);
  if (vaultBalanceBefore === null) {
    const verdict: CrossingVerdict = {
      verdict: 'UNKNOWN',
      clause: '',
      code: 'MISSING_BALANCE',
      reason: 'the treasury realm did not report a live balance',
      rows: [],
      operational: [],
      error: 'the treasury realm did not report a live balance',
      errorCode: 'MISSING_BALANCE',
    };
    return { verdict, clauseId: '', memo: input.memo };
  }
  const verdict = await simulateCrossing(
    rpc,
    plan.policyPackage,
    plan.treasuryPackage,
    {
      action: input.action,
      recipient: input.recipient,
      amount: input.amount,
      agentAddr,
      vaultBalanceBefore,
      argExtra: input.memo,
    },
  );
  const clauseId = verdict.clause || verdict.rows[0]?.clause || '';
  return { verdict, clauseId, memo: input.memo };
}

export interface ScanResult {
  scan: RealmScan;
}

/** Scan any Onyx realm: functions, files, exact source, hashes, crossings. */
export async function scanRealmPath(path: string): Promise<ScanResult> {
  const { rpc } = rpcFromPlan();
  const scan = await scanRealm(rpc, path);
  return { scan };
}

export interface VerifyCheck {
  name: string;
  status: 'PASS' | 'FAIL' | 'BLOCKED';
  detail: string;
  code: string;
}

export interface VerifyResult {
  checks: VerifyCheck[];
  overall: 'PASS' | 'FAIL' | 'BLOCKED';
  pkgPath: string;
}

/** Verify the deployed policy realm over the public RPC. */
export async function verifyDeployment(): Promise<VerifyResult> {
  const { plan, rpc } = rpcFromPlan();
  const pkgPath = plan.policyPackage;
  const checks: VerifyCheck[] = [];

  try {
    const status = await rpc.status();
    const network = status.node_info?.network ?? '';
    const height = status.sync_info?.latest_block_height ?? '';
    checks.push({
      name: 'status',
      status: 'PASS',
      detail: `node reachable (network=${network || 'unknown'}, height=${height || 'unknown'})`,
      code: '',
    });
  } catch (error) {
    const info = error instanceof OnyxRpcError ? error : null;
    checks.push({
      name: 'status',
      status: 'FAIL',
      detail: (error as Error).message,
      code: info?.code ?? 'RPC_TRANSPORT_ERROR',
    });
  }

  try {
    const files = await rpc.qfile(pkgPath);
    const hasSource = /\.(gno|gnomod\.toml)/i.test(files) && files.trim().length > 0;
    checks.push({
      name: 'vm/qfile',
      status: hasSource ? 'PASS' : 'FAIL',
      detail: hasSource
        ? `${pkgPath} exposes its source files`
        : `${pkgPath} returned no source files`,
      code: hasSource ? '' : 'RPC_QUERY_FAILED',
    });
  } catch (error) {
    const info = error instanceof OnyxRpcError ? error : null;
    const blocked = info?.code === RPC_CODE_EXEC_DISABLED;
    checks.push({
      name: 'vm/qfile',
      status: blocked ? 'BLOCKED' : 'FAIL',
      detail: blocked ? `${info.message} (the package itself is not the blocker)` : (error as Error).message,
      code: info?.code ?? 'RPC_QUERY_FAILED',
    });
  }

  try {
    const value = await rpc.qeval(pkgPath, 'GetStatsJSON()');
    checks.push({
      name: 'vm/qeval',
      status: 'PASS',
      detail: `policy realm answered GetStatsJSON(): ${value.slice(0, 120)}`,
      code: '',
    });
  } catch (error) {
    const info = error instanceof OnyxRpcError ? error : null;
    const blocked = info?.code === RPC_CODE_EXEC_DISABLED;
    checks.push({
      name: 'vm/qeval',
      status: blocked ? 'BLOCKED' : 'FAIL',
      detail: blocked ? `${info.message} (node policy: rpc.allow_code_execution = false)` : (error as Error).message,
      code: info?.code ?? 'RPC_QUERY_FAILED',
    });
  }

  try {
    const rendered = await rpc.qrender(pkgPath, '');
    checks.push({
      name: 'vm/qrender',
      status: 'PASS',
      detail: `policy realm rendered ${rendered.length} characters`,
      code: '',
    });
  } catch (error) {
    const info = error instanceof OnyxRpcError ? error : null;
    const blocked = info?.code === RPC_CODE_EXEC_DISABLED;
    checks.push({
      name: 'vm/qrender',
      status: blocked ? 'BLOCKED' : 'FAIL',
      detail: blocked ? `${info.message} (node policy: rpc.allow_code_execution = false)` : (error as Error).message,
      code: info?.code ?? 'RPC_QUERY_FAILED',
    });
  }

  const overall: VerifyResult['overall'] = checks.some((check) => check.status === 'FAIL')
    ? 'FAIL'
    : checks.some((check) => check.status === 'BLOCKED')
      ? 'BLOCKED'
      : 'PASS';

  return { checks, overall, pkgPath };
}
