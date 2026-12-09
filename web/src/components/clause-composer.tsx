'use client';

import { useCallback, useMemo, useState } from 'react';
import { paramsFor, predicateSource, registrationCall, ruleText, type ClauseDraft } from './clause-predicate';
import type { CrossingTrace } from './crossing-ledger';

/**
 * The clause composer: write a plain-language rule, compile it with Groq,
 * read the deterministic predicate, red-team it, dry-run a crossing against
 * the live realm, and register the clause on chain.
 *
 * Every call goes to the real API routes. When a call fails the error stays
 * where it happened and offers a Retry: nothing is faked to keep the panel
 * looking busy.
 */

export interface ComposerProps {
  policyPackage: string;
  treasuryPackage: string;
  knownClauseIds: string[];
  onTrace: (trace: CrossingTrace) => void;
}

interface CompiledClause extends ClauseDraft {
  enabled: boolean;
}

interface AuditRow {
  clause: string;
  verdict: 'ALLOWED' | 'HALTED';
  code: string;
  reason: string;
}

interface RedteamCase {
  id?: string;
  title?: string;
  attempt?: string;
  expected?: string;
  expectedCode?: string;
  why?: string;
}

interface AdenaAccount {
  status?: string;
  message?: string;
  data?: { address?: string; chainId?: string };
}

interface AdenaResponseLike {
  status?: string;
  message?: string;
  data?: { hash?: string; txhash?: string; height?: string };
}

interface AdenaWindow {
  adena?: {
    GetAccount?: () => Promise<AdenaAccount>;
    DoContract?: (params: {
      messages: unknown[];
      gasFee: number;
      gasWanted: number;
    }) => Promise<AdenaResponseLike>;
  };
}

const MSG_CALL = '/vm.m_call';
const GAS_FEE = 1_000_000;
const GAS_WANTED = 10_000_000;

export function ClauseComposer({ policyPackage, treasuryPackage, knownClauseIds, onTrace }: ComposerProps) {
  const [rule, setRule] = useState('');
  const [realm, setRealm] = useState(policyPackage);
  const [clauseId, setClauseId] = useState('');
  const [tab, setTab] = useState<'predicate' | 'redteam'>('predicate');

  const [compiled, setCompiled] = useState<CompiledClause[]>([]);
  const [compileError, setCompileError] = useState('');
  const [compiling, setCompiling] = useState(false);

  const [cases, setCases] = useState<RedteamCase[]>([]);
  const [redteamError, setRedteamError] = useState('');
  const [redteaming, setRedteaming] = useState(false);

  const [action, setAction] = useState('AgentPayout');
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('100000ugnot');
  const [statuteId, setStatuteId] = useState('');
  const [audit, setAudit] = useState<AuditRow | null>(null);
  const [inspectError, setInspectError] = useState('');
  const [inspecting, setInspecting] = useState(false);

  const [registerError, setRegisterError] = useState('');
  const [registering, setRegistering] = useState(false);
  const [registered, setRegistered] = useState('');

  const draft: ClauseDraft | null = compiled[0] ?? null;
  const effectiveClauseId = clauseId.trim() || draft?.id || '';

  const compile = useCallback(async () => {
    setCompiling(true);
    setCompileError('');
    setRegistered('');
    try {
      const response = await fetch('/api/compile', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // /api/compile takes one field today: the plain-language intent. The
        // target realm and the clause ID are operator inputs for the
        // registration and dry-run steps, so they are not smuggled into the
        // compiler request.
        body: JSON.stringify({ intent: rule }),
      });
      const json = (await response.json()) as {
        ok?: boolean;
        result?: { clauses?: CompiledClause[] };
        error?: string;
      };
      if (!response.ok || !json.ok || !Array.isArray(json.result?.clauses) || json.result.clauses.length === 0) {
        setCompileError(json.error ?? 'the compiler did not return a clause');
        return;
      }
      setCompiled(json.result.clauses);
      setCases([]);
      setRedteamError('');
    } catch (caught) {
      setCompileError((caught as Error).message);
    } finally {
      setCompiling(false);
    }
  }, [rule, realm, clauseId]);

  const redteam = useCallback(async () => {
    if (!draft) {
      setRedteamError('compile a clause first');
      return;
    }
    setRedteaming(true);
    setRedteamError('');
    try {
      const response = await fetch('/api/redteam', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: draft.kind, param: draft.param }),
      });
      const json = (await response.json()) as {
        ok?: boolean;
        result?: { cases?: RedteamCase[] };
        error?: string;
      };
      if (!response.ok || !json.ok || !Array.isArray(json.result?.cases)) {
        setRedteamError(json.error ?? 'the red team did not return cases');
        return;
      }
      setCases(json.result.cases);
    } catch (caught) {
      setRedteamError((caught as Error).message);
    } finally {
      setRedteaming(false);
    }
  }, [draft]);

  const dryRun = useCallback(async () => {
    setInspecting(true);
    setInspectError('');
    setAudit(null);
    try {
      const response = await fetch('/api/inspect', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action,
          recipient,
          amount,
          statuteId: statuteId.trim() || effectiveClauseId || knownClauseIds[0] || '',
        }),
      });
      const json = (await response.json()) as {
        ok?: boolean;
        result?: AuditRow;
        error?: string;
      };
      if (!response.ok || !json.ok || !json.result) {
        setInspectError(json.error ?? 'the simulation could not be completed');
        return;
      }
      const row = json.result;
      setAudit(row);
      onTrace({
        id: `dry-${Date.now()}`,
        source: 'simulated',
        frames: [
          { id: 'action', label: 'Crossing', detail: `${row.clause || statuteId || 'clause'} · ${action}` },
          { id: 'recipient', label: 'Recipient', detail: recipient, mono: true },
          { id: 'amount', label: 'Amount', detail: amount, mono: true },
        ],
        verdict: row.verdict === 'ALLOWED' ? 'ALLOWED' : 'HALTED',
        verdictCode: row.code,
        reason: row.reason,
      });
    } catch (caught) {
      setInspectError((caught as Error).message);
    } finally {
      setInspecting(false);
    }
  }, [action, recipient, amount, statuteId, effectiveClauseId, knownClauseIds, onTrace]);

  const register = useCallback(async () => {
    if (!draft) {
      setRegisterError('compile a clause first');
      return;
    }
    const id = effectiveClauseId;
    if (!id) {
      setRegisterError('give the clause an id before registering it');
      return;
    }
    setRegistering(true);
    setRegisterError('');
    setRegistered('');
    try {
      const wallet = (window as unknown as AdenaWindow).adena;
      if (!wallet?.DoContract || !wallet.GetAccount) {
        setRegisterError('no wallet extension is available in this browser, so nothing was broadcast');
        return;
      }
      const account = await wallet.GetAccount();
      const caller = account?.data?.address ?? '';
      if (!caller) {
        setRegisterError(account?.message ?? 'the wallet did not return an account, so nothing was broadcast');
        return;
      }
      // The realm signature is RegisterClause(id, kind, params ...string):
      // one argument for an amount clause, two for a window cap, one per
      // target for the allowlists.
      const args = [id, draft.kind, ...paramsFor(draft.kind, draft.param ?? '')];
      const response = await wallet.DoContract({
        messages: [
          {
            type: MSG_CALL,
            value: {
              caller,
              send: '',
              max_deposit: '',
              pkg_path: realm,
              func: 'RegisterClause',
              args,
            },
          },
        ],
        gasFee: GAS_FEE,
        gasWanted: GAS_WANTED,
      });
      const hash = response?.data?.hash ?? response?.data?.txhash ?? '';
      if (response?.status && response.status !== 'success') {
        setRegisterError(response.message ?? 'the wallet refused the registration');
        return;
      }
      setRegistered(hash ? `Registered in transaction ${hash}` : 'Registered on chain');
    } catch (caught) {
      setRegisterError((caught as Error).message);
    } finally {
      setRegistering(false);
    }
  }, [draft, effectiveClauseId, realm]);

  const callPreview = useMemo(
    () => (draft ? registrationCall(realm, { ...draft, id: effectiveClauseId || draft.id }) : ''),
    [draft, realm, effectiveClauseId],
  );

  return (
    <section className="sheet" aria-label="Clause composer">
      <div className="sheet-head">
        <div>
          <p className="eyebrow">Composer</p>
          <h2 className="mt-3 font-display text-[26px] leading-tight tracking-[-0.03em]">Draft a new clause</h2>
        </div>
        <span className="stamp stamp-muted">Groq · Onyx</span>
      </div>

      <div className="sheet-body p-6">
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
            Rule in plain language
          </span>
          <textarea
            className="field mt-2 min-h-[110px]"
            name="intent"
            value={rule}
            placeholder="No agent may move more than 1 GNOT out of the treasury in a single crossing."
            onChange={(event) => setRule(event.target.value)}
          />
        </label>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
              Target realm
            </span>
            <input
              className="field mt-2"
              name="realm"
              value={realm}
              onChange={(event) => setRealm(event.target.value)}
            />
          </label>
          <label className="block">
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
              Clause ID
            </span>
            <input
              className="field mt-2"
              name="clauseId"
              value={clauseId}
              placeholder={draft?.id ?? 'single-outflow-cap'}
              onChange={(event) => setClauseId(event.target.value)}
            />
          </label>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button type="button" className="btn" onClick={() => void compile()} disabled={compiling || rule.trim().length < 8}>
            {compiling ? 'Compiling…' : 'Compile with Groq'}
          </button>
          <span className="ledger-mono text-[var(--color-ink2)]">POST /api/compile</span>
        </div>

        {compileError ? (
          <div role="alert" className="mt-5 border-l-2 border-[var(--color-halt)] pl-4">
            <p className="text-[14px] leading-relaxed">{compileError}</p>
            <button type="button" className="btn btn-ghost mt-3 min-h-[36px] px-4" onClick={() => void compile()}>
              Retry
            </button>
          </div>
        ) : null}

        <div className="mt-8" data-testid="compiled-clauses">
          <div className="flex gap-4 border-b border-[var(--color-rule)]" role="tablist" aria-label="Compiled clause views">
            {(['predicate', 'redteam'] as const).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className="pb-3 font-mono text-[11px] uppercase tracking-[0.16em]"
                style={{ color: tab === key ? 'var(--color-ink)' : 'var(--color-ink2)' }}
                onClick={() => setTab(key)}
              >
                {key === 'predicate' ? 'Predicate' : 'Red-team'}
              </button>
            ))}
          </div>

          {tab === 'predicate' ? (
            <div role="tabpanel" className="pt-5">
              {compiled.length === 0 ? (
                <p className="text-[14px] leading-relaxed text-[var(--color-ink2)]">
                  Compile a rule above to see the deterministic predicate the realm will evaluate.
                </p>
              ) : null}
              {compiled.map((clause) => (
                  <article key={clause.id} className="border-b border-[var(--color-rule)] pb-5 last:border-b-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-3">
                      <h3 className="font-display text-[19px] tracking-[-0.02em]">{clause.kind}</h3>
                      <span className="ledger-mono text-[var(--color-ink2)]">{clause.id}</span>
                    </div>
                    <p className="mt-2 text-[14px] leading-relaxed text-[var(--color-ink2)]">
                      {ruleText(clause.kind, clause.param)}
                    </p>
                    {clause.reason ? (
                      <p className="mt-2 text-[13px] leading-relaxed text-[var(--color-ink2)]">{clause.reason}</p>
                    ) : null}
                    <pre className="ledger-mono mt-4 overflow-x-auto border border-[var(--color-rule)] bg-[var(--color-paper)] p-4 text-[12px] leading-relaxed">
                      {predicateSource(clause)}
                    </pre>
                    <p className="ledger-mono mt-3 text-[var(--color-ink2)]">param · {clause.param || '—'}</p>
                  </article>
                ))}

                <div className="mt-7">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                    Dry-run a crossing
                  </p>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                        Action
                      </span>
                      <input
                        className="field mt-2"
                        name="action"
                        value={action}
                        onChange={(event) => setAction(event.target.value)}
                      />
                    </label>
                    <label className="block">
                      <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                        Amount
                      </span>
                      <input
                        className="field mt-2"
                        name="amount"
                        value={amount}
                        onChange={(event) => setAmount(event.target.value)}
                      />
                    </label>
                  </div>
                  <label className="mt-4 block">
                    <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                      Recipient
                    </span>
                    <input
                      className="field mt-2"
                      name="recipient"
                      value={recipient}
                      placeholder="gno.land/r/deployer/treasury"
                      onChange={(event) => setRecipient(event.target.value)}
                    />
                  </label>
                  <label className="mt-4 block">
                    <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                      Clause under test
                    </span>
                    <input
                      className="field mt-2"
                      name="statuteId"
                      value={statuteId}
                      placeholder={effectiveClauseId || knownClauseIds[0] || 'single-outflow-cap'}
                      onChange={(event) => setStatuteId(event.target.value)}
                    />
                  </label>

                  <div className="mt-5 flex flex-wrap items-center gap-3">
                    <button type="button" className="btn" onClick={() => void dryRun()} disabled={inspecting}>
                      {inspecting ? 'Running…' : 'Dry-run against the realm'}
                    </button>
                    <span className="ledger-mono text-[var(--color-ink2)]">POST /api/inspect</span>
                  </div>

                  {inspectError ? (
                    <div role="alert" className="mt-5 border-l-2 border-[var(--color-halt)] pl-4">
                      <p className="text-[14px] leading-relaxed">{inspectError}</p>
                      <button type="button" className="btn btn-ghost mt-3 min-h-[36px] px-4" onClick={() => void dryRun()}>
                        Retry
                      </button>
                    </div>
                  ) : null}

                  {audit ? (
                    <div className="mt-5 border border-[var(--color-rule)] p-4" data-testid="audit-row">
                      <div className="flex items-center justify-between gap-4">
                        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                          Audit row
                        </p>
                        <span className={audit.verdict === 'ALLOWED' ? 'stamp stamp-allowed' : 'stamp stamp-halted'}>
                          {audit.verdict}
                        </span>
                      </div>
                      <dl className="mt-3 space-y-2 text-[14px]">
                        <div>
                          <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                            Clause
                          </dt>
                          <dd className="ledger-mono mt-1">{audit.clause || '—'}</dd>
                        </div>
                        {audit.code ? (
                          <div>
                            <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                              Code
                            </dt>
                            <dd className="ledger-mono mt-1 text-[var(--color-halt)]">{audit.code}</dd>
                          </div>
                        ) : null}
                        {audit.reason ? (
                          <div>
                            <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                              Reason
                            </dt>
                            <dd className="mt-1 leading-relaxed">{audit.reason}</dd>
                          </div>
                        ) : null}
                      </dl>
                    </div>
                  ) : null}
                </div>

                <div className="mt-8 border-t border-[var(--color-rule)] pt-6">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">
                    Register on chain
                  </p>
                  <p className="ledger-mono mt-3">{callPreview || '—'}</p>
                  <p className="mt-2 text-[13px] leading-relaxed text-[var(--color-ink2)]">
                    Registration is a signed realm call from your wallet. Nothing is broadcast until
                    the wallet signs it.
                  </p>
                  <button
                    type="button"
                    className="btn mt-4"
                    onClick={() => void register()}
                    disabled={registering || !draft}
                  >
                    {registering ? 'Registering…' : 'Register on-chain'}
                  </button>
                  {registerError ? (
                    <div role="alert" className="mt-4 border-l-2 border-[var(--color-halt)] pl-4">
                      <p className="text-[14px] leading-relaxed">{registerError}</p>
                      <button
                        type="button"
                        className="btn btn-ghost mt-3 min-h-[36px] px-4"
                        onClick={() => void register()}
                      >
                        Retry
                      </button>
                    </div>
                  ) : null}
                  {registered ? (
                    <p role="status" className="stamp stamp-allowed mt-4">
                      {registered}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : (
              <div role="tabpanel" className="pt-5">
                <button type="button" className="btn btn-ghost" onClick={() => void redteam()} disabled={redteaming}>
                  {redteaming ? 'Red-teaming…' : 'Red-team this clause'}
                </button>
                {redteamError ? (
                  <div role="alert" className="mt-5 border-l-2 border-[var(--color-halt)] pl-4">
                    <p className="text-[14px] leading-relaxed">{redteamError}</p>
                    <button type="button" className="btn btn-ghost mt-3 min-h-[36px] px-4" onClick={() => void redteam()}>
                      Retry
                    </button>
                  </div>
                ) : null}
                {cases.length > 0 ? (
                  <ul className="mt-5 space-y-4" data-testid="redteam-cases">
                    {cases.map((entry, index) => (
                      <li key={entry.id ?? index} className="border border-[var(--color-rule)] p-4">
                        <div className="flex flex-wrap items-baseline justify-between gap-3">
                          <span className="font-display text-[17px]">{entry.title ?? `Case ${index + 1}`}</span>
                          <span
                            className={
                              entry.expected === 'ALLOWED' ? 'stamp stamp-allowed' : 'stamp stamp-halted'
                            }
                          >
                            {entry.expected ?? 'UNKNOWN'}
                          </span>
                        </div>
                        {entry.attempt ? (
                          <p className="mt-2 text-[14px] leading-relaxed text-[var(--color-ink2)]">{entry.attempt}</p>
                        ) : null}
                        {entry.expectedCode ? (
                          <p className="ledger-mono mt-2 text-[var(--color-halt)]">{entry.expectedCode}</p>
                        ) : null}
                        {entry.why ? (
                          <p className="mt-2 text-[13px] leading-relaxed text-[var(--color-ink2)]">{entry.why}</p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            )}
        </div>
      </div>
    </section>
  );
}
