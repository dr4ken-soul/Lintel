import type { Metadata } from 'next';
import { InspectPanel } from '@/components/inspect-panel';
import { RealmInspector } from '@/components/realm-inspector';
import { loadDeploymentPlan } from '@/lib/deployment';
import { OnyxRpc } from '@/lib/gno/client';
import { detectCodeExecutionDisabled } from '@/lib/onyx/live';

export const metadata: Metadata = {
  title: 'Inspect: read a realm as the node serves it',
  description:
    'Scan any Onyx realm over the public RPC: exported functions, exact source files, SHA-256 hashes and the crossing matrix.',
};

export const dynamic = 'force-dynamic';

/**
 * The inspector.
 *
 * It reads realms, it does not simulate them: the scan goes to the node and
 * the page shows what came back, including the refusals.
 */
export default async function InspectPage() {
  const plan = loadDeploymentPlan();
  const codeExecutionDisabled = await detectCodeExecutionDisabled(
    new OnyxRpc({ rpcUrl: plan.rpcUrl, chainId: plan.chainId, timeoutMs: 12_000 }),
    plan.policyPackage,
  );

  return (
    <div className="mx-auto max-w-[1400px] px-5 py-12 md:px-8 md:py-16">
      <p className="section-index">INSPECT</p>

      <div className="mt-8 grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
        <div>
          <h1 className="font-display text-[clamp(30px,4.6vw,56px)] leading-[1] tracking-[-0.055em]">
            Read a realm the way the node serves it.
          </h1>
          <p className="mt-5 max-w-[54ch] text-[16px] leading-relaxed text-[var(--color-ink2)]">
            Point the inspector at any realm on Onyx. It asks the node for the exported function
            signatures and for the exact bytes of every file, hashes those bytes, and maps the
            cross-realm calls it finds. When a query is refused, the refusal is shown.
          </p>

          <dl className="mt-8 grid grid-cols-2 gap-px border border-[var(--color-rule)] bg-[var(--color-rule)]">
            {[
              { label: 'RPC', value: plan.rpcUrl },
              { label: 'Chain', value: plan.chainId },
              { label: 'Policy realm', value: plan.policyPackage },
              { label: 'Treasury realm', value: plan.treasuryPackage },
            ].map((item) => (
              <div key={item.label} className="bg-[var(--color-sheet)] px-5 py-4">
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                  {item.label}
                </dt>
                <dd className="ledger-mono mt-1 break-all text-[13px]">{item.value}</dd>
              </div>
            ))}
          </dl>

          <p className="mt-8 text-[13px] leading-relaxed text-[var(--color-ink2)]">
            The paths above come from the deployment manifest
            {plan.source === 'manifest' ? (
              <>
                {' '}
                (<span className="ledger-mono">{plan.manifestPath}</span>)
              </>
            ) : (
              ' (the manifest was not readable here, so the environment was used)'
            )}
            .
          </p>

          {plan.overrides.length > 0 ? (
            <p className="mt-3 text-[13px] leading-relaxed text-[var(--color-ink2)]">
              Overridden at runtime by{' '}
              <span className="ledger-mono">{plan.overrides.join(', ')}</span>.
            </p>
          ) : null}
        </div>

        <div className="space-y-8">
          <RealmInspector defaultPath={plan.policyPackage} />
          <InspectPanel
            policyPackage={plan.policyPackage}
            treasuryPackage={plan.treasuryPackage}
            codeExecutionDisabled={codeExecutionDisabled}
            statuteIds={[]}
          />
        </div>
      </div>
    </div>
  );
}
