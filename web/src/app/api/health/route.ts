import { NextResponse } from 'next/server';
import { loadRealmView } from '@/lib/gno/server';
import { loadDeploymentPlan } from '@/lib/deployment';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/health. Reports node reachability and whether Groq is configured. */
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
      package: deployment.deploymentStatus === 'deployed' ? realm.policyPackage : null,
      deploymentStatus: deployment.deploymentStatus,
      codeExecutionDisabled: realm.codeExecutionDisabled,
      error: realm.error,
      stats: realm.stats,
    },
    groq: { configured: Boolean(process.env.GROQ_API_KEY) },
  });
}
