'use client';

export interface RedteamCase {
  id?: string;
  title?: string;
  attempt?: string;
  expected?: string;
  expectedCode?: string;
  why?: string;
}

export function ClauseRedteamPanel({
  cases,
  error,
  busy,
  onRun,
}: {
  cases: RedteamCase[];
  error: string;
  busy: boolean;
  onRun: () => void;
}) {
  return (
    <div role="tabpanel" className="pt-5">
      <button type="button" className="btn btn-ghost" onClick={onRun} disabled={busy}>
        {busy ? 'Red-teaming…' : 'Red-team this clause'}
      </button>
      {error ? (
        <div role="alert" className="mt-5 border-l-2 border-[var(--color-halt)] pl-4">
          <p className="text-[14px] leading-relaxed">{error}</p>
          <button type="button" className="btn btn-ghost mt-3 min-h-[36px] px-4" onClick={onRun}>Retry</button>
        </div>
      ) : null}
      {cases.length > 0 ? (
        <ul className="mt-5 space-y-4" data-testid="redteam-cases">
          {cases.map((entry, index) => (
            <li key={entry.id ?? index} className="border border-[var(--color-rule)] p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <span className="font-display text-[17px]">{entry.title ?? `Case ${index + 1}`}</span>
                <span className={entry.expected === 'ALLOWED' ? 'stamp stamp-allowed' : 'stamp stamp-halted'}>
                  {entry.expected ?? 'UNKNOWN'}
                </span>
              </div>
              {entry.attempt ? <p className="mt-2 text-[14px] leading-relaxed text-[var(--color-ink2)]">{entry.attempt}</p> : null}
              {entry.expectedCode ? <p className="ledger-mono mt-2 text-[var(--color-halt)]">{entry.expectedCode}</p> : null}
              {entry.why ? <p className="mt-2 text-[13px] leading-relaxed text-[var(--color-ink2)]">{entry.why}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
