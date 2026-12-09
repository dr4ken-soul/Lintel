import type { StatuteClause } from '@/lib/gno/queries';

export interface StatuteSheetProps {
  title: string;
  subtitle?: string;
  status: 'allowed' | 'halted' | 'muted' | 'live';
  statusLabel: string;
  clauses: StatuteClause[];
  meta?: { label: string; value: string }[];
}

/**
 * The Living Statute Sheet: a statute rendered as one sheet of ruled paper
 * with an index column and a body column.
 */
export function StatuteSheet({ title, subtitle, status, statusLabel, clauses, meta = [] }: StatuteSheetProps) {
  const stampClass =
    status === 'allowed'
      ? 'stamp stamp-allowed'
      : status === 'halted'
        ? 'stamp stamp-halted'
        : status === 'live'
          ? 'stamp stamp-live'
          : 'stamp stamp-muted';

  return (
    <section className="sheet" aria-label={title}>
      <div className="sheet-head">
        <div>
          <h1 className="sheet-title">{title}</h1>
          {subtitle ? <p className="sheet-sub">{subtitle}</p> : null}
        </div>
        <span className={stampClass}>{statusLabel}</span>
      </div>

      {meta.length > 0 ? (
        <div className="sheet-body grid grid-cols-2 border-b border-[var(--color-rule)] md:grid-cols-4">
          {meta.map((item) => (
            <div key={item.label} className="border-r border-[var(--color-rule)] px-5 py-4 last:border-r-0">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">{item.label}</p>
              <p className="ledger-mono mt-1">{item.value}</p>
            </div>
          ))}
        </div>
      ) : null}

      <div className="sheet-body">
        {clauses.length === 0 ? (
          <p className="px-6 py-8 text-[14px] text-[var(--color-ink2)]">
            No clause has been registered for this statute yet.
          </p>
        ) : (
          clauses.map((clause, index) => (
            <div key={`${clause.id}-${index}`} className="sheet-row">
              <div className="sheet-index">{String(index + 1).padStart(2, '0')}</div>
              <div className="sheet-cell">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h2 className="font-display text-[19px] tracking-[-0.03em]">{clause.kind}</h2>
                  <span className={clause.enabled ? 'stamp stamp-allowed' : 'stamp stamp-muted'}>
                    {clause.enabled ? 'Armed' : 'Dormant'}
                  </span>
                </div>
                <p className="ledger-mono mt-2 text-[var(--color-ink2)]">
                  {clause.id}
                  {clause.param ? ` · ${clause.param}` : ''}
                </p>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
