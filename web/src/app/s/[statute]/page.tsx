import type { Metadata } from 'next';
import Link from 'next/link';
import { External } from '@/components/icons';
import { StatuteSheet } from '@/components/statute-sheet';
import { loadDeploymentPlan } from '@/lib/deployment';
import { OnyxRpc } from '@/lib/gno/client';
import { readPolicyRealm } from '@/lib/onyx/live';
import {
  canonicalStatutePayload,
  decodeStatutePermalink,
  encodeStatutePermalink,
  type StatutePermalinkPayload,
} from '@/lib/perm';
import { findStatute, statutePath, statutePayload, STATUTES, type StatuteSummary } from '@/lib/site';

interface PageProps {
  params: Promise<{ statute: string }>;
}

export const dynamic = 'force-dynamic';

/**
 * The statute permalink.
 *
 * The segment is a base64url encoded v1 statute document. Legacy example
 * slugs remain readable, but their registration status is always checked on
 * chain and they are never presented as armed from the catalog alone. A valid document
 * renders the rule, the predicate, the parameters and the SHA-256 of the
 * document, plus the live registration status read from the policy realm. A
 * malformed document renders a halt sheet with HTTP 200: the permalink is
 * broken, not the site.
 */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { statute } = await params;
  const decoded = decodeStatutePermalink(statute);
  const legacy = decoded.ok ? null : findStatute(statute);
  const title = decoded.ok ? decoded.payload.id : legacy?.name;
  return { title: title ? `${title}: Living Statute Sheet` : 'Statute: malformed permalink' };
}

export default async function StatutePage({ params }: PageProps) {
  const { statute } = await params;
  const decoded = decodeStatutePermalink(statute);
  const legacy: StatuteSummary | null = decoded.ok ? null : findStatute(statute) ?? null;

  if (!decoded.ok && !legacy) {
    return (
      <div className="mx-auto max-w-[1400px] px-5 py-12 md:px-8 md:py-16">
        <p className="section-index">LIVING STATUTE SHEET</p>
        <div className="mt-8">
          <StatuteSheet
            title="Halted permalink"
            subtitle="This statute link could not be decoded, so no statute is shown."
            status="halted"
            statusLabel="HALTED"
            clauses={[]}
            meta={[
              { label: 'Reason', value: decoded.reason },
              { label: 'Token', value: statute.slice(0, 48) },
              { label: 'Codec', value: 'base64url JSON · v1' },
              { label: 'Status', value: 'HTTP 200 · malformed input' },
            ]}
          />
        </div>
        <p className="mt-6 text-[14px] leading-relaxed text-[var(--color-ink2)]">
          A statute permalink carries the rule, the predicate and the parameters in the link itself.
          This one does not decode into a v1 statute document.
        </p>
        <Link href="/" className="text-link mt-4 inline-block">
          Back to the statute ledger
        </Link>
      </div>
    );
  }

  const payload: StatutePermalinkPayload = decoded.ok ? decoded.payload : statutePayload(legacy!);
  const title = decoded.ok ? payload.id : legacy!.name;

  const plan = loadDeploymentPlan();
  const rpc = new OnyxRpc({ rpcUrl: plan.rpcUrl, chainId: plan.chainId });

  let registration: {
    state: 'registered' | 'dormant' | 'missing' | 'unreadable';
    detail: string;
  } = { state: 'unreadable', detail: 'the policy realm could not be read' };
  try {
    const realm = await readPolicyRealm(rpc, plan.policyPackage);
    const match = realm?.statutes.find((clause) => clause.id === payload.id);
    if (!match) {
      registration = {
        state: 'missing',
        detail: `no clause with the id ${payload.id} is registered on ${plan.policyPackage}`,
      };
    } else if (!match.enabled) {
      registration = {
        state: 'dormant',
        detail: `the clause ${match.id} is registered but dormant`,
      };
    } else {
      registration = {
        state: 'registered',
        detail: `the clause ${match.id} is armed on ${plan.policyPackage}`,
      };
    }
  } catch (error) {
    registration = { state: 'unreadable', detail: (error as Error).message };
  }

  const { createHash } = await import('node:crypto');
  const sha = createHash('sha256').update(canonicalStatutePayload(payload), 'utf8').digest('hex');
  const permalink = encodeStatutePermalink(payload);

  return (
    <div className="mx-auto max-w-[1400px] px-5 py-12 md:px-8 md:py-16">
      <p className="section-index">LIVING STATUTE SHEET</p>

      <div className="mt-8">
        <StatuteSheet
          title={title}
          subtitle={payload.rule}
          status={registration.state === 'registered' ? 'live' : 'muted'}
          statusLabel={
            registration.state === 'registered'
              ? 'Armed on Onyx'
              : registration.state === 'dormant'
                ? 'Dormant on Onyx'
                : registration.state === 'missing'
                  ? 'Not registered'
                  : 'Registration unreadable'
          }
          clauses={[
            {
              id: payload.id,
              kind: payload.kind,
              param: payload.params.join(', '),
              enabled: registration.state === 'registered',
            },
          ]}
          meta={[
            { label: 'Rule', value: payload.rule },
            { label: 'Predicate', value: payload.predicate },
            { label: 'Params', value: payload.params.join(', ') || 'not available' },
            { label: 'SHA-256', value: sha },
          ]}
        />
      </div>

      <div className="mt-6 border border-[var(--color-rule)] bg-[var(--color-paper)] p-5 text-[14px] leading-relaxed">
        <p className="font-display text-[17px] tracking-[-0.03em]">Live registration</p>
        <p className="mt-2 text-[var(--color-ink2)]">{registration.detail}</p>
        <p className="mt-2 text-[13px] text-[var(--color-ink2)]">
          Permalink codec: base64url JSON, version {payload.v}. The sheet above is rendered from the
          document in the link; the registration line is read from the node.
        </p>
        <p className="ledger-mono mt-2 break-all text-[12px] text-[var(--color-ink2)]">
          /s/{permalink}
        </p>
      </div>

      <section className="mt-10" aria-labelledby="other-statutes-heading">
        <h2 id="other-statutes-heading" className="font-display text-[22px] tracking-[-0.035em]">
          Reference clauses
        </h2>
        <ul className="mt-4 grid gap-4 md:grid-cols-3">
          {STATUTES.map((other) => (
            <li key={other.slug} className="sheet p-5">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                {other.kind}
              </p>
              <h3 className="font-display mt-2 text-[19px] tracking-[-0.03em]">{other.name}</h3>
              <p className="mt-2 text-[14px] leading-relaxed text-[var(--color-ink2)]">{other.summary}</p>
              <Link href={statutePath(other)} className="text-link mt-4 inline-block">
                Read the sheet <External className="inline-block h-3.5 w-3.5 align-[-0.1em]" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <Link href="/vault" className="text-link mt-6 inline-block">
        See the crossing ledger
      </Link>
    </div>
  );
}
