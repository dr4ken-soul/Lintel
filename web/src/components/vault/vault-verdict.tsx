'use client';

import type { DryRunResult } from '@/lib/onyx/actions';

export function VaultVerdict({ result }: { result: DryRunResult }) {
  return (
    <div className="mt-6 border-t border-[var(--color-rule)] pt-5" data-testid="vault-verdict">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Dry-run verdict</p>
        <span className={result.verdict.verdict === 'ALLOWED' ? 'stamp stamp-allowed' : result.verdict.verdict === 'HALTED' ? 'stamp stamp-halted' : 'stamp stamp-muted'}>
          {result.verdict.verdict}
        </span>
      </div>
      <dl className="mt-4 grid gap-4 text-[14px] sm:grid-cols-2">
        <div><dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Clause</dt><dd className="ledger-mono mt-1">{result.verdict.clause || 'unknown'}</dd></div>
        <div><dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Halt code</dt><dd className="ledger-mono mt-1">{result.verdict.code || 'not available'}</dd></div>
        <div className="sm:col-span-2"><dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Reason</dt><dd className="mt-1 leading-relaxed">{result.verdict.reason || 'not available'}</dd></div>
      </dl>
      {result.verdict.rows.length > 0 ? (
        <ul className="mt-5 space-y-2">
          {result.verdict.rows.map((row, index) => (
            <li key={`${row.clause}-${index}`} className="flex flex-wrap items-baseline gap-3 border-b border-[var(--color-rule)] pb-2">
              <span className="ledger-mono text-[13px]">{row.clause || 'unfiled'}</span>
              <span className="ledger-mono text-[12px] text-[var(--color-ink2)]">{row.kind}</span>
              <span className={row.result === 'ALLOWED' ? 'stamp stamp-allowed' : 'stamp stamp-halted'}>{row.result}</span>
              {row.reason ? <span className="text-[13px] text-[var(--color-ink2)]">{row.reason}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {result.verdict.operational.length > 0 ? (
        <ul className="mt-4 space-y-2">
          {result.verdict.operational.map((verdict, index) => (
            <li key={`${verdict.clause}-${index}`} className="flex flex-wrap items-baseline gap-3">
              <span className="ledger-mono text-[13px]">{verdict.clause || 'vault'}</span>
              <span className="ledger-mono text-[12px] text-[var(--color-ink2)]">{verdict.kind}</span>
              <span className={verdict.allowed ? 'stamp stamp-allowed' : 'stamp stamp-halted'}>{verdict.allowed ? 'ALLOWED' : 'HALTED'}</span>
              {verdict.reason ? <span className="text-[13px] text-[var(--color-ink2)]">{verdict.reason}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {result.verdict.error ? <p className="mt-4 text-[13px] leading-relaxed text-[var(--color-ink2)]">{result.verdict.error}</p> : null}
    </div>
  );
}
