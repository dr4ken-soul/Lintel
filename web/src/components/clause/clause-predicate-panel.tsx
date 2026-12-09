'use client';

import { predicateSource, ruleText, type ClauseDraft } from '../clause-predicate';

export interface CompiledClause extends ClauseDraft {
  enabled: boolean;
}

export function ClausePredicate({ clauses }: { clauses: CompiledClause[] }) {
  if (clauses.length === 0) {
    return <p className="text-[14px] leading-relaxed text-[var(--color-ink2)]">Compile a rule above to see the deterministic predicate the realm will evaluate.</p>;
  }
  return (
    <>
      {clauses.map((clause) => (
        <article key={clause.id} className="border-b border-[var(--color-rule)] pb-5 last:border-b-0">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h3 className="font-display text-[19px] tracking-[-0.02em]">{clause.kind}</h3>
            <span className="ledger-mono text-[var(--color-ink2)]">{clause.id}</span>
          </div>
          <p className="mt-2 text-[14px] leading-relaxed text-[var(--color-ink2)]">{ruleText(clause.kind, clause.param)}</p>
          {clause.reason ? <p className="mt-2 text-[13px] leading-relaxed text-[var(--color-ink2)]">{clause.reason}</p> : null}
          <pre className="ledger-mono mt-4 overflow-x-auto border border-[var(--color-rule)] bg-[var(--color-paper)] p-4 text-[12px] leading-relaxed">
            {predicateSource(clause)}
          </pre>
          <p className="ledger-mono mt-3 text-[var(--color-ink2)]">param · {clause.param || 'not available'}</p>
        </article>
      ))}
    </>
  );
}
