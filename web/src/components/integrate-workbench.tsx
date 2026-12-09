"use client";

import { useState } from 'react';
import ReactMarkdown from 'react-markdown';

export interface IntegrateWorkbenchProps {
  policyPackage: string;
  treasuryPackage: string;
  groqConfigured: boolean;
  codeExecutionDisabled: boolean;
}

interface ClauseSpec {
  id: string;
  kind: string;
  param: string;
  enabled?: boolean;
  reason?: string;
}

/**
 * The integration workbench: compile a rule, read the clause JSON, then
 * red-team the clause that was produced.
 */
export function IntegrateWorkbench({
  policyPackage,
  treasuryPackage,
  groqConfigured,
  codeExecutionDisabled,
}: IntegrateWorkbenchProps) {
  const [intent, setIntent] = useState('No agent may move more than 1 GNOT out of the treasury in a single crossing.');
  const [clauses, setClauses] = useState<ClauseSpec[]>([]);
  const [cases, setCases] = useState<unknown[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'compile' | 'redteam' | ''>('');
  const [notes, setNotes] = useState('');

  async function compile() {
    setBusy('compile');
    setError('');
    setCases([]);
    try {
      const response = await fetch('/api/compile', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ intent }),
      });
      const json = (await response.json()) as {
        ok?: boolean;
        result?: { clauses?: ClauseSpec[] };
        error?: string;
      };
      if (!response.ok || !json.ok || !json.result?.clauses) {
        setError(json.error ?? 'the compiler did not return clauses');
        return;
      }
      setClauses(json.result.clauses);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy('');
    }
  }

  async function redteam() {
    const clause = clauses[0];
    if (!clause) {
      setError('compile a clause first');
      return;
    }
    setBusy('redteam');
    setError('');
    try {
      const response = await fetch('/api/redteam', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: clause.kind, param: clause.param }),
      });
      const json = (await response.json()) as {
        ok?: boolean;
        result?: { cases?: unknown[] };
        error?: string;
      };
      if (!response.ok || !json.ok || !json.result?.cases) {
        setError(json.error ?? 'the red team did not return cases');
        return;
      }
      setCases(json.result.cases);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy('');
    }
  }

  return (
    <section className="sheet p-6" aria-label="Integration workbench">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-[24px] tracking-[-0.04em]">Clause workbench</h2>
        <span className={groqConfigured ? 'stamp stamp-allowed' : 'stamp stamp-halted'}>
          {groqConfigured ? 'Groq configured' : 'Groq not configured'}
        </span>
      </div>

      <label className="mt-6 block">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Rule in plain language</span>
        <textarea
          className="field mt-2 min-h-[110px]"
          value={intent}
          onChange={(event) => setIntent(event.target.value)}
          name="intent"
        />
      </label>

      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" className="btn" onClick={() => void compile()} disabled={busy !== ''}>
          {busy === 'compile' ? 'Compiling…' : 'Compile clause'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => void redteam()} disabled={busy !== '' || clauses.length === 0}>
          {busy === 'redteam' ? 'Red-teaming…' : 'Red-team clause'}
        </button>
      </div>

      {error ? (
        <p role="alert" className="mt-5 border-l-2 border-[var(--color-warn)] pl-4 text-[14px] leading-relaxed">
          {error}
        </p>
      ) : null}

      {clauses.length > 0 ? (
        <div className="mt-6" data-testid="compiled-clauses">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Compiled clauses</p>
          <ul className="mt-3 space-y-3">
            {clauses.map((clause) => (
              <li key={clause.id} className="border border-[var(--color-rule)] p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <span className="font-display text-[17px] tracking-[-0.03em]">{clause.kind}</span>
                  <span className="ledger-mono text-[var(--color-ink2)]">{clause.id}</span>
                </div>
                {clause.param ? <p className="ledger-mono mt-2">{clause.param}</p> : null}
                {clause.reason ? <p className="mt-2 text-[13px] leading-relaxed text-[var(--color-ink2)]">{clause.reason}</p> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {cases.length > 0 ? (
        <div className="mt-6" data-testid="redteam-cases">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Red-team cases</p>
          <ul className="mt-3 space-y-3">
            {cases.map((entry, index) => (
              <li key={index} className="border border-[var(--color-rule)] p-4">
                <div className="prose-lintel">
                  <ReactMarkdown>{`### ${String((entry as { title?: string }).title ?? `Case ${index + 1}`)}\n\n${String((entry as { attempt?: string }).attempt ?? '')}\n\n**Expected:** ${String((entry as { expected?: string }).expected ?? '')}${(entry as { expectedCode?: string }).expectedCode ? ` (${String((entry as { expectedCode?: string }).expectedCode)})` : ''}\n\n${String((entry as { why?: string }).why ?? '')}`}</ReactMarkdown>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <label className="mt-6 block">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Operator notes</span>
        <textarea
          className="field mt-2 min-h-[80px]"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          name="notes"
          placeholder="Draft the rule you want to register…"
        />
      </label>

      <dl className="mt-6 grid gap-4 border-t border-[var(--color-rule)] pt-5 sm:grid-cols-2">
        <div>
          <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Policy realm</dt>
          <dd className="ledger-mono mt-1">{policyPackage}</dd>
        </div>
        <div>
          <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Treasury realm</dt>
          <dd className="ledger-mono mt-1">{treasuryPackage}</dd>
        </div>
      </dl>

      {codeExecutionDisabled ? (
        <p className="mt-5 text-[13px] leading-relaxed text-[var(--color-ink2)]">
          This node refuses realm code execution over RPC, so registering a compiled clause against it
          is not possible right now.
        </p>
      ) : null}
    </section>
  );
}
