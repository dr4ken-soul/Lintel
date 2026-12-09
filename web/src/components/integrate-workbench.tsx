"use client";

import { useState } from 'react';
import {
  compileRequestBody,
  postCompile,
  postRedteam,
  redteamRequestBody,
  CompileArtifact,
  RedteamAttacks,
  DEFAULT_ATTACK_COUNT,
  DEFAULT_COMPILE_CLAUSE_ID,
  DEFAULT_COMPILE_NETWORK,
} from './clause-composer';
import type { CompileRequestBody, CompileResponseBody, RedteamRequestBody, RedteamResponseBody } from '@/lib/types';

export interface IntegrateWorkbenchProps {
  policyPackage: string;
  treasuryPackage: string;
  groqConfigured: boolean;
  codeExecutionDisabled: boolean;
}

/** The exact compile request the workbench sends. */
export function workbenchCompileRequest(input: {
  rule: string;
  target: string;
  func?: string;
  clauseId: string;
  network: string;
}): CompileRequestBody {
  return compileRequestBody(input);
}

/** The exact red-team request the workbench sends. */
export function workbenchRedteamRequest(input: {
  rule: string;
  target: string;
  n: number;
}): RedteamRequestBody {
  return redteamRequestBody(input);
}

/**
 * The integration workbench: compile a rule into Gno, read the artifact the
 * compiler returned, then red-team the same rule.
 *
 * The wire shapes are the approved ones: the compiler takes
 * {rule,target,func?,clauseId,network} and answers
 * {gno,params,hash,model,elapsedMs}; the red team takes {rule,target,n} and
 * answers {attacks,model,elapsedMs}.
 */
export function IntegrateWorkbench({
  policyPackage,
  treasuryPackage,
  groqConfigured,
  codeExecutionDisabled,
}: IntegrateWorkbenchProps) {
  const [rule, setRule] = useState('No agent may move more than 1 GNOT out of the treasury in a single crossing.');
  const [func, setFunc] = useState('');
  const [clauseId, setClauseId] = useState(DEFAULT_COMPILE_CLAUSE_ID);
  const [network, setNetwork] = useState(DEFAULT_COMPILE_NETWORK);
  const [attackCount, setAttackCount] = useState(DEFAULT_ATTACK_COUNT);
  const [artifact, setArtifact] = useState<CompileResponseBody | null>(null);
  const [attacks, setAttacks] = useState<RedteamResponseBody | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'compile' | 'redteam' | ''>('');
  const [notes, setNotes] = useState('');

  async function compile() {
    setBusy('compile');
    setError('');
    try {
      const result = await postCompile(
        workbenchCompileRequest({ rule, target: policyPackage, func, clauseId, network }),
      );
      setArtifact(result);
      setAttacks(null);
    } catch (caught) {
      // The artifact already on screen stays there: the failure halts in
      // place and the operator can try again.
      setError((caught as Error).message);
    } finally {
      setBusy('');
    }
  }

  async function redteam() {
    if (!rule.trim()) {
      setError('write a rule first');
      return;
    }
    setBusy('redteam');
    setError('');
    try {
      const result = await postRedteam(
        workbenchRedteamRequest({ rule, target: policyPackage, n: attackCount }),
      );
      setAttacks(result);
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
          value={rule}
          onChange={(event) => setRule(event.target.value)}
          name="rule"
        />
      </label>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Target realm</span>
          <input className="field mt-2" value={policyPackage} name="target" readOnly />
        </label>
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Clause ID</span>
          <input
            className="field mt-2"
            value={clauseId}
            name="clauseId"
            onChange={(event) => setClauseId(event.target.value)}
          />
        </label>
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Function name</span>
          <input
            className="field mt-2"
            value={func}
            name="func"
            placeholder="MaxSingleOutflow"
            onChange={(event) => setFunc(event.target.value)}
          />
        </label>
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Network</span>
          <input
            className="field mt-2"
            value={network}
            name="network"
            onChange={(event) => setNetwork(event.target.value)}
          />
        </label>
      </div>

      <div className="mt-5 flex flex-wrap items-end gap-4">
        <button type="button" className="btn" onClick={() => void compile()} disabled={busy !== ''}>
          {busy === 'compile' ? 'Compiling…' : 'Compile clause'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => void redteam()} disabled={busy !== '' || rule.trim().length === 0}>
          {busy === 'redteam' ? 'Red-teaming…' : 'Red-team clause'}
        </button>
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Attacks</span>
          <input
            className="field mt-2 w-24"
            type="number"
            min={1}
            max={5}
            name="n"
            value={attackCount}
            onChange={(event) => setAttackCount(Number(event.target.value))}
          />
        </label>
      </div>

      {error ? (
        <p role="alert" className="mt-5 border-l-2 border-[var(--color-warn)] pl-4 text-[14px] leading-relaxed">
          {error}
        </p>
      ) : null}

      {artifact ? (
        <div className="mt-6" data-testid="compiled-clauses">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Compiled Gno</p>
          <CompileArtifact result={artifact} />
        </div>
      ) : null}

      {attacks ? (
        <div className="mt-6" data-testid="redteam-cases">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Red-team attacks</p>
          <RedteamAttacks result={attacks} />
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
