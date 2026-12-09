import type { Metadata } from 'next';
import { IntegrateRungs, VerifyRung, type IntegrateRung } from '@/components/integrate-rungs';
import { IntegrateWorkbench } from '@/components/integrate-workbench';
import { VaultSimulator } from '@/components/vault-simulator';
import { WalletConnect } from '@/components/wallet-connect';
import { clauseSeedCalls, loadDeploymentPlan } from '@/lib/deployment';
import { OnyxRpc } from '@/lib/gno/client';
import { detectCodeExecutionDisabled } from '@/lib/onyx/live';

export const metadata: Metadata = {
  title: 'Integrate — four rungs to a live statute',
  description:
    'Import the package, register the clauses, scope the MCP session and verify the deployment on Onyx.',
};

export const dynamic = 'force-dynamic';

/**
 * The integration workbench.
 *
 * Four rungs, in order, each with the exact command to run. Every path comes
 * from the deployment manifest or the deployment library, so the commands
 * always point at the packages that were actually deployed.
 */
export default async function IntegratePage() {
  const plan = loadDeploymentPlan();
  const clauseCalls = clauseSeedCalls(plan.seedCalls);
  const groqConfigured = Boolean(process.env.GROQ_API_KEY);
  const codeExecutionDisabled = await detectCodeExecutionDisabled(
    new OnyxRpc({ rpcUrl: plan.rpcUrl, chainId: plan.chainId, timeoutMs: 12_000 }),
    plan.policyPackage,
  );

  const registerCommands = clauseCalls.map(
    (call) =>
      `gnokey maketx call -pkgpath ${call.pkgpath || plan.policyPackage} -func ${call.func} -args ${call.args
        .map((arg) => `"${arg}"`)
        .join(' ')} -gas-fee 4000ugnot -gas-wanted 4000000 -chainid ${plan.chainId} -remote ${plan.rpcUrl} <keyname>`,
  );

  const rungs: IntegrateRung[] = [
    {
      id: 'import',
      title: 'Import the package',
      summary:
        'The pure package holds the clause semantics; the two realms hold the state. Import the pure package into your own realm so both sides judge a crossing by the same definition.',
      command: `import core "${plan.purePackage}"`,
      detail: `Deployed package paths: pure ${plan.purePackage}, policy ${plan.policyPackage}, treasury ${plan.treasuryPackage}.`,
    },
    {
      id: 'register',
      title: 'Register the clauses',
      summary:
        'Each statute is a clause registration on the policy realm. The calls below come from the committed seed plan, so the arguments match the deployed signatures.',
      command:
        registerCommands.length > 0
          ? registerCommands.join('\n')
          : '# no seed plan was readable here — register your clauses directly',
      detail:
        plan.seedCalls.length === 0
          ? 'The seed plan could not be read on this host, so no registration call is shown.'
          : `${clauseCalls.length} clause registration${clauseCalls.length === 1 ? '' : 's'} from the seed plan.`,
    },
    {
      id: 'scope',
      title: 'Scope the MCP session',
      summary:
        'The gno MCP server reads and writes on chain. Point its session at the realms you deployed so the agent works inside your statute, and keep the write scope on the chain you deployed to.',
      command: `gnomcp profile use ${plan.chainId}\n# scope the session to the deployed realms:\n# ${plan.policyPackage}\n# ${plan.treasuryPackage}`,
      detail: `Session scope follows the deployment: chain ${plan.chainId}, RPC ${plan.rpcUrl}, realms ${plan.policyPackage} and ${plan.treasuryPackage}.`,
    },
    {
      id: 'verify',
      title: 'Verify the deployment',
      summary:
        'Four live checks against the node: the status, the source files, a realm query and the rendered page. A node that refuses code execution is reported as blocked, not as a failure of your deployment.',
      command: `node scripts/verify-live.mjs --rpc-url ${plan.rpcUrl} --chain-id ${plan.chainId} --pkg-path ${plan.policyPackage}`,
      detail: 'The same checks run in this page against the configured node.',
    },
  ];

  return (
    <div className="mx-auto max-w-[1400px] px-5 py-12 md:px-8 md:py-16">
      <p className="section-index">INTEGRATE</p>

      <div className="mt-8 grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
        <div>
          <h1 className="font-display text-[clamp(30px,4.6vw,56px)] leading-[1] tracking-[-0.055em]">
            Four rungs to a live statute.
          </h1>
          <p className="mt-5 max-w-[54ch] text-[16px] leading-relaxed text-[var(--color-ink2)]">
            Import the package, register the clauses, scope the MCP session, verify the deployment.
            Each rung gives the exact command, built from the manifest that records what was
            actually deployed.
          </p>

          <div className="mt-8 space-y-5 text-[14px] leading-relaxed text-[var(--color-ink2)]">
            <p>
              <span className="ledger-mono text-[var(--color-ink)]">POST /api/compile</span> — turn an
              intent into clause JSON.
            </p>
            <p>
              <span className="ledger-mono text-[var(--color-ink)]">POST /api/redteam</span> — generate
              adversarial crossing cases for a clause.
            </p>
            <p>
              <span className="ledger-mono text-[var(--color-ink)]">POST /api/inspect</span> — simulate a
              crossing against the live realm.
            </p>
          </div>

          <p className="mt-8 border-l-2 border-[var(--color-warn)] pl-4 text-[13px] leading-relaxed text-[var(--color-ink2)]">
            The compile and red-team routes call Groq with a server-side key. Without{' '}
            <code className="ledger-mono">GROQ_API_KEY</code> configured they answer with an explicit
            <code className="ledger-mono"> GROQ_NOT_CONFIGURED </code> error rather than a fake result.
          </p>

          <div className="mt-8">
            <WalletConnect />
          </div>

          <p className="mt-8 text-[13px] leading-relaxed text-[var(--color-ink2)]">
            Paths come from{' '}
            {plan.source === 'manifest' ? (
              <span className="ledger-mono">{plan.manifestPath}</span>
            ) : (
              <span>
                the environment, because the deployment manifest was not readable here
                {plan.reason ? ` (${plan.reason})` : ''}
              </span>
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

        <div>
          <IntegrateRungs rungs={rungs} />
          <div className="sheet mt-6 p-6">
            <h2 className="font-display text-[22px] tracking-[-0.035em]">Live verification</h2>
            <VerifyRung pkgPath={plan.policyPackage} />
          </div>
          <div className="mt-6">
            <IntegrateWorkbench
              policyPackage={plan.policyPackage}
              treasuryPackage={plan.treasuryPackage}
              groqConfigured={groqConfigured}
              codeExecutionDisabled={codeExecutionDisabled}
            />
          </div>
          <div className="mt-6">
            <VaultSimulator policyPackage={plan.policyPackage} treasuryPackage={plan.treasuryPackage} />
          </div>
        </div>
      </div>
    </div>
  );
}
