"use client";

import { useState } from 'react';
import { verifyDeployment, type VerifyResult } from '@/lib/onyx/actions';

export interface IntegrateRung {
  id: string;
  title: string;
  summary: string;
  command: string;
  detail: string;
}

/**
 * The four rungs of an integration.
 *
 * Each rung carries the exact command an operator runs, with a copy button.
 * The commands are built from the deployment manifest, never from a string
 * typed into a component.
 */
export function IntegrateRungs({ rungs }: { rungs: IntegrateRung[] }) {
  return (
    <ol className="mt-8 space-y-6" data-testid="integrate-rungs">
      {rungs.map((rung, index) => (
        <li key={rung.id} className="sheet p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="font-display text-[22px] tracking-[-0.035em]">
              <span className="ledger-mono mr-3 text-[13px] text-[var(--color-ink2)]">
                {String(index + 1).padStart(2, '0')}
              </span>
              {rung.title}
            </h2>
          </div>
          <p className="mt-3 max-w-[62ch] text-[15px] leading-relaxed text-[var(--color-ink2)]">
            {rung.summary}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <code className="ledger-mono block w-full overflow-x-auto border border-[var(--color-rule)] bg-[var(--color-paper)] px-4 py-3 text-[12px]">
              {rung.command}
            </code>
            <CopyButton value={rung.command} label={`Copy rung ${index + 1}`} />
          </div>
          {rung.detail ? (
            <p className="mt-3 text-[13px] leading-relaxed text-[var(--color-ink2)]">{rung.detail}</p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

/** A copy button that says so when the clipboard is unavailable. */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState('');

  async function copy() {
    try {
      if (!navigator.clipboard) {
        setState('the clipboard is not available in this browser');
        return;
      }
      await navigator.clipboard.writeText(value);
      setState('copied');
    } catch (error) {
      setState((error as Error).message);
    }
  }

  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className="btn btn-ghost min-h-[40px] px-4" onClick={() => void copy()}>
        {label}
      </button>
      {state ? (
        <span role="status" className="text-[12px] text-[var(--color-ink2)]">
          {state}
        </span>
      ) : null}
    </span>
  );
}

/** The verify rung: the live checks, run on demand against the node. */
export function VerifyRung({ pkgPath }: { pkgPath: string }) {
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function verify() {
    setBusy(true);
    setError('');
    try {
      setResult(await verifyDeployment());
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-6">
      <button type="button" className="btn" onClick={() => void verify()} disabled={busy} data-testid="integrate-verify">
        {busy ? 'Verifying…' : 'Verify the deployment'}
      </button>
      <p className="mt-3 text-[13px] leading-relaxed text-[var(--color-ink2)]">
        The checks run against <span className="ledger-mono">{pkgPath}</span> on the configured node.
      </p>

      {error ? (
        <p role="alert" className="mt-4 border-l-2 border-[var(--color-warn)] pl-4 text-[14px] leading-relaxed">
          {error}
        </p>
      ) : null}

      {result ? (
        <ul className="mt-4 divide-y divide-[var(--color-rule)]" data-testid="integrate-verify-checks">
          {result.checks.map((check) => (
            <li key={check.name} className="flex flex-wrap items-baseline gap-3 py-2">
              <span className="ledger-mono text-[13px]">{check.name}</span>
              <span
                className={
                  check.status === 'PASS'
                    ? 'stamp stamp-allowed'
                    : check.status === 'BLOCKED'
                      ? 'stamp stamp-muted'
                      : 'stamp stamp-halted'
                }
              >
                {check.status}
              </span>
              <span className="text-[13px] leading-relaxed text-[var(--color-ink2)]">{check.detail}</span>
              {check.code ? <span className="ledger-mono text-[12px] text-[var(--color-ink2)]">{check.code}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
