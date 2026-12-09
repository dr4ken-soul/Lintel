import type { Metadata } from 'next';
import { HomeHero } from '@/components/home-hero';
import { LivingStatuteHome } from '@/components/living-statute-home';
import { loadRealmView } from '@/lib/gno/server';

export const metadata: Metadata = {
  title: 'Lintel — the Living Statute Sheet',
  description:
    'Write a plain-language rule, compile it into deterministic Gno, and halt any crossing call that violates it on Onyx.',
};

export const dynamic = 'force-dynamic';

/**
 * The home screen is the Living Statute Sheet: the live statute on the left,
 * the composer underneath it, and the crossing trace rail on the right.
 */
export default async function HomePage() {
  const realm = await loadRealmView();

  return (
    <>
      <HomeHero />

      <LivingStatuteHome
        clauses={realm.statutes}
        receipts={realm.receipts}
        stats={realm.stats}
        error={realm.error}
        codeExecutionDisabled={realm.codeExecutionDisabled}
        nodeState={realm.nodeStatus.state}
        policyPackage={realm.policyPackage}
        treasuryPackage={realm.treasuryPackage}
      />
    </>
  );
}
