import { NextResponse } from 'next/server';
import { loadRealmView } from '@/lib/gno/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/health — reports node reachability and whether Groq is configured. */
export async function GET() {
  const realm = await loadRealmView();
  return NextResponse.json({
    ok: realm.nodeStatus.state === 'live',
    network: {
      state: realm.nodeStatus.state,
      chainId: realm.nodeStatus.chainId,
      blockHeight: realm.nodeStatus.blockHeight,
      message: realm.nodeStatus.message,
    },
    realm: {
      package: realm.policyPackage,
      codeExecutionDisabled: realm.codeExecutionDisabled,
      error: realm.error,
      stats: realm.stats,
    },
    groq: { configured: Boolean(process.env.GROQ_API_KEY) },
  });
}
