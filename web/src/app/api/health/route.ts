import { NextResponse } from 'next/server';
import { loadRealmView } from '@/lib/gno/server';
import { loadDeploymentPlan } from '@/lib/deployment';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/health.
 *
 * Reports node reachability, the deployment state and whether Groq is
 * configured. The realm block names the package the app actually reads: the
 * one the deployment manifest records, never a literal namespace.
 */
export async function GET() {
  const realm = await loadRealmView();
  const deployment = loadDeploymentPlan();
  return NextResponse.json({
    ok: realm.nodeStatus.state === 'live',
    network: {
      state: realm.nodeStatus.state,
      chainId: realm.nodeStatus.chainId,
      blockHeight: realm.nodeStatus.blockHeight,
      message: realm.nodeStatus.message,
    },
    realm: {
      package: realm.policyPackage || null,
      deploymentStatus: deployment.deploymentStatus,
      codeExecutionDisabled: realm.codeExecutionDisabled,
      error: realm.error,
      stats: realm.stats,
    },
    deployment: {
      status: deployment.deploymentStatus,
      source: deployment.source,
      chainId: deployment.chainId,
      rpcUrl: deployment.rpcUrl,
      policyPackage: deployment.policyPackage || null,
      treasuryPackage: deployment.treasuryPackage || null,
      purePackage: deployment.purePackage || null,
      approval: deployment.manifest?.approval ?? null,
    },
    groq: { configured: Boolean(process.env.GROQ_API_KEY) },
  });
}
