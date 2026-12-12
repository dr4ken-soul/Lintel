'use client';

import { useCallback, useMemo, useState } from 'react';
import type { CrossingTrace } from './crossing-ledger';
import { useLintel } from './state-provider';
import { ClauseDryRunPanel, type AuditRow } from './clause/clause-dry-run-panel';
import { ClauseRegisterPanel } from './clause/clause-register-panel';
import { ONYX_GNOWEB_URL, ONYX_RPC_URL } from '@/lib/wallet/receipt';
import { candidateEvaluated, type CanonicalAttempt } from '@/lib/candidate-evaluation';
import type {
  ApiErrorBody,
  CompileRequestBody,
  CompileResponseBody,
  RedteamRequestBody,
  RedteamResponseBody,
} from '@/lib/types';

/**
 * The clause composer: write a plain-language rule, compile it with Groq,
 * read the generated Gno, red-team the rule, dry-run a crossing against the
 * live realm, and register the clause on chain.
 *
 * Every call goes to the real API routes and uses the approved wire shapes:
 * POST /api/compile takes {rule,target,func?,clauseId,network} and answers
 * {gno,params,hash,model,elapsedMs}; POST /api/redteam takes {rule,target,n}
 * and answers {attacks,model,elapsedMs}. When a call fails the error stays
 * where it happened and offers a Retry: nothing is faked to keep the panel
 * looking busy.
 */

/** The chain the composer compiles and registers for. */
export const DEFAULT_COMPILE_NETWORK = 'onyx-1';

/** The clause id used until the operator writes their own. */
export const DEFAULT_COMPILE_CLAUSE_ID = 'single-outflow-cap';

/** How many attacks the red-team route is asked for. */
export const DEFAULT_ATTACK_COUNT = 3;

export interface CompileInput {
  rule: string;
  target: string;
  func?: string;
  clauseId: string;
  network: string;
}

/**
 * The exact compile request body. The optional function name is only sent
 * when the operator wrote one, so the body never carries empty fields.
 */
export function compileRequestBody(input: CompileInput): CompileRequestBody {
  const body: CompileRequestBody = {
    rule: input.rule.trim(),
    target: input.target.trim(),
    clauseId: input.clauseId.trim(),
    network: input.network.trim(),
  };
  const func = input.func?.trim();
  if (func) body.func = func;
  return body;
}

/** The exact red-team request body: the rule, the target and the count. */
export function redteamRequestBody(input: { rule: string; target: string; n: number }): RedteamRequestBody {
  return {
    rule: input.rule.trim(),
    target: input.target.trim(),
    n: Math.min(5, Math.max(1, Math.trunc(input.n))),
  };
}

function errorText(json: unknown, fallback: string): string {
  if (json && typeof json === 'object' && 'error' in json) {
    const error = (json as ApiErrorBody).error;
    if (typeof error === 'string' && error.trim()) return error;
  }
  return fallback;
}

function isCompileResponse(json: unknown): json is CompileResponseBody {
  if (!json || typeof json !== 'object') return false;
  const record = json as Record<string, unknown>;
  return (
    typeof record.gno === 'string' &&
    record.gno.length > 0 &&
    Array.isArray(record.params) &&
    typeof record.hash === 'string' &&
    typeof record.model === 'string' &&
    typeof record.elapsedMs === 'number'
  );
}

function isRedteamResponse(json: unknown): json is RedteamResponseBody {
  if (!json || typeof json !== 'object') return false;
  const record = json as Record<string, unknown>;
  if (!Array.isArray(record.attacks)) return false;
  if (typeof record.model !== 'string' || typeof record.elapsedMs !== 'number') return false;
  return record.attacks.every(
    (attack) =>
      attack &&
      typeof attack === 'object' &&
      typeof (attack as { label?: unknown }).label === 'string' &&
      typeof (attack as { text?: unknown }).text === 'string' &&
      Array.isArray((attack as { args?: unknown }).args),
  );
}

/** POST the compile request and return the compiler artifact verbatim. */
export async function postCompile(
  body: CompileRequestBody,
  fetchImpl: typeof fetch = fetch,
): Promise<CompileResponseBody> {
  const response = await fetchImpl('/api/compile', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new Error(errorText(json, 'the compiler request failed'));
  }
  if (!isCompileResponse(json)) {
    throw new Error('the compiler did not return a Gno artifact');
  }
  return json;
}

/** POST the red-team request and return the attacks verbatim. */
export async function postRedteam(
  body: RedteamRequestBody,
  fetchImpl: typeof fetch = fetch,
): Promise<RedteamResponseBody> {
  const response = await fetchImpl('/api/redteam', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new Error(errorText(json, 'the red-team request failed'));
  }
  if (!isRedteamResponse(json)) {
    throw new Error('the red team did not return attacks');
  }
  return json;
}

/** The predicate function the compiled source declares, if any. */
export function predicateName(gno: string): string {
  const match = /func\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(gno ?? '');
  return match?.[1] ?? '';
}

/** The realm arguments for a compiled artifact: its id, its predicate and its typed values. */
export function registrationArgs(
  clauseId: string,
  gno: string,
  params: { name: string; type: string; value: string | number | boolean }[],
  func?: string,
): string[] {
  const name = func?.trim() || predicateName(gno);
  if (!name) return [];
  return [clauseId, name, ...params.map((param) => String(param.value))];
}

/** The exact realm call the register panel shows. */
export function registrationPreview(args: string[]): string {
  if (args.length === 0) return '';
  return `RegisterClause(${args.map((arg) => JSON.stringify(arg)).join(', ')})`;
}

type RegistrationParam = { name: string; type: string; value: string | number | boolean };

function findRegistrationParam(
  params: RegistrationParam[],
  names: string[],
): RegistrationParam | undefined {
  const wanted = new Set(names.map((name) => name.toLowerCase().replace(/[^a-z0-9]/g, '')));
  return params.find((param) =>
    wanted.has(param.name.toLowerCase().replace(/[^a-z0-9]/g, '')),
  );
}

function registrationAmount(param: RegistrationParam | undefined): string {
  if (!param) return '0';
  const raw = String(param.value).trim().replace(/ugnot$/i, '');
  return /^\d+$/.test(raw) ? raw : '0';
}

function registrationInt(param: RegistrationParam | undefined): string {
  if (!param) return '0';
  const raw = String(param.value).trim();
  return /^-?\d+$/.test(raw) ? raw : '0';
}

function registrationBool(param: RegistrationParam | undefined): string {
  if (!param) return 'false';
  const raw = String(param.value).trim().toLowerCase();
  return raw === 'true' || raw === '1' ? 'true' : 'false';
}

function registrationList(param: RegistrationParam | undefined): string {
  if (!param) return '';
  return String(param.value)
    .split(/[,;\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .join(',');
}

function registrationKind(param: RegistrationParam | undefined): string {
  const kind = String(param?.value ?? 'AmountLimit').trim().toLowerCase().replace(/[^a-z]/g, '');
  const kinds: Record<string, string> = {
    amountlimit: 'AmountLimit',
    spendcap: 'AmountLimit',
    maxsingleoutflow: 'AmountLimit',
    recipientallowlist: 'RecipientAllowlist',
    allowlist: 'RecipientAllowlist',
    originlock: 'OriginLock',
    functionlock: 'FunctionLock',
    windowcap: 'WindowCap',
    reservefloor: 'ReserveFloor',
    directuser: 'DirectUser',
  };
  return kinds[kind] ?? 'AmountLimit';
}

/**
 * The exact treasury.RegisterClause argument list.
 *
 * Policy mutation is protected: a direct wallet call to the policy realm is
 * refused. The wallet therefore calls the treasury wrapper, which crosses
 * into policy as the authenticated protected realm. The signer address is
 * the agent whose statute is registered, so no call is produced without it.
 */
export function treasuryRegistrationArgs(input: {
  agentAddr: string;
  clauseId: string;
  title: string;
  gnoSource: string;
  params: RegistrationParam[];
}): string[] {
  const agentAddr = input.agentAddr.trim();
  const clauseId = input.clauseId.trim();
  if (!agentAddr || !clauseId || !input.gnoSource) return [];
  const amount = findRegistrationParam(input.params, ['maxAmount', 'amount', 'limit', 'cap']);
  const windowBlocks = findRegistrationParam(input.params, ['windowBlocks', 'blocks', 'window']);
  const windowCap = findRegistrationParam(input.params, ['windowCap', 'windowLimit']);
  const reserve = findRegistrationParam(input.params, [
    'minReserveBps',
    'reserveFloorBps',
    'reserveBps',
  ]);
  const recipients = findRegistrationParam(input.params, [
    'recipientsCSV',
    'recipients',
    'allowedRecipients',
  ]);
  const blocked = findRegistrationParam(input.params, [
    'blockedFuncsCSV',
    'blockedFuncs',
    'blockedFunctions',
  ]);
  const direct = findRegistrationParam(input.params, ['requireDirect', 'directUser']);
  const kind = findRegistrationParam(input.params, ['kind', 'clauseKind']);
  return [
    agentAddr,
    clauseId,
    input.title.trim() || clauseId,
    registrationKind(kind),
    registrationAmount(amount),
    registrationInt(windowBlocks),
    registrationAmount(windowCap),
    registrationInt(reserve),
    registrationList(recipients),
    registrationList(blocked),
    registrationBool(direct),
    input.gnoSource,
  ];
}

/**
 * The compiled artifact, rendered exactly as the compiler returned it: the
 * Gno source verbatim, its SHA-256, the measured time, the model and the
 * typed parameters.
 */
export function CompileArtifact({ result }: { result: CompileResponseBody }) {
  return (
    <div data-testid="compile-artifact">
      <pre
        className="ledger-mono mt-4 overflow-x-auto border border-[var(--color-rule)] bg-[var(--color-paper)] p-4 text-[12px] leading-relaxed"
        data-testid="compile-gno"
      >
        {result.gno}
      </pre>
      <dl className="mt-4 grid gap-4 sm:grid-cols-3">
        <div>
          <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">SHA-256</dt>
          <dd className="ledger-mono mt-1 break-all text-[12px]" data-testid="compile-hash">
            {result.hash}
          </dd>
        </div>
        <div>
          <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Elapsed</dt>
          <dd className="ledger-mono mt-1" data-testid="compile-elapsed">
            {result.elapsedMs} ms
          </dd>
        </div>
        <div>
          <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Model</dt>
          <dd className="ledger-mono mt-1 break-all text-[12px]" data-testid="compile-model">
            {result.model}
          </dd>
        </div>
      </dl>
      <div className="mt-5">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Typed parameters</p>
        {result.params.length === 0 ? (
          <p className="mt-2 text-[13px] leading-relaxed text-[var(--color-ink2)]">
            The compiled source takes no parameters.
          </p>
        ) : (
          <ul className="mt-3 space-y-2" data-testid="compile-params">
            {result.params.map((param) => (
              <li key={param.name} className="ledger-mono border border-[var(--color-rule)] p-3 text-[12px]">
                <span className="text-[var(--color-ink2)]">{param.name}</span>
                <span className="mx-2 stamp stamp-muted">{param.type}</span>
                <span>{String(param.value)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** The red-team attacks, rendered as label, prose and argument list. */
export function RedteamAttacks({ result }: { result: RedteamResponseBody }) {
  return (
    <div data-testid="redteam-attacks">
      <p className="ledger-mono mt-4 text-[12px] text-[var(--color-ink2)]">
        {result.model} · {result.elapsedMs} ms
      </p>
      <ul className="mt-4 space-y-4" data-testid="redteam-attack-list">
        {result.attacks.map((attack, index) => (
          <li key={`${attack.label}-${index}`} className="border border-[var(--color-rule)] p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <span className="font-display text-[17px]" data-testid="attack-label">
                {attack.label}
              </span>
            </div>
            <p className="mt-2 text-[14px] leading-relaxed" data-testid="attack-text">
              {attack.text}
            </p>
            {attack.args.length > 0 ? (
              <p className="ledger-mono mt-2 text-[12px] text-[var(--color-ink2)]" data-testid="attack-args">
                {attack.args.join(' · ')}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function candidateEvaluationStatus(
  attempts: CanonicalAttempt[],
  verified: boolean,
): string {
  if (verified) return '7 canonical attempts verified';
  if (attempts.length === 0) return 'canonical evaluation not run';
  const definite = attempts.filter(
    (attempt) => attempt.verdict === 'ALLOWED' || attempt.verdict === 'HALTED',
  ).length;
  return `${definite} of ${attempts.length} canonical attempts verified`;
}

export interface ComposerProps {
  policyPackage: string;
  treasuryPackage: string;
  knownClauseIds: string[];
  onTrace: (trace: CrossingTrace) => void;
}

/** The clause composer: compile, inspect, red-team and register a statute. */
export function ClauseComposer({ policyPackage, treasuryPackage, knownClauseIds, onTrace }: ComposerProps) {
  const { openReceipt } = useLintel();
  const [rule, setRule] = useState('');
  const [realm, setRealm] = useState(policyPackage);
  const [func, setFunc] = useState('');
  const [clauseId, setClauseId] = useState(DEFAULT_COMPILE_CLAUSE_ID);
  const [network, setNetwork] = useState(DEFAULT_COMPILE_NETWORK);
  const [tab, setTab] = useState<'predicate' | 'redteam'>('predicate');
  const [artifact, setArtifact] = useState<CompileResponseBody | null>(null);
  const [compileError, setCompileError] = useState('');
  const [compiling, setCompiling] = useState(false);
  const [attacks, setAttacks] = useState<RedteamResponseBody | null>(null);
  const [redteamError, setRedteamError] = useState('');
  const [redteaming, setRedteaming] = useState(false);
  const [attackCount, setAttackCount] = useState(DEFAULT_ATTACK_COUNT);
  const [agentAddr, setAgentAddr] = useState('');
  const [action, setAction] = useState('AgentPayout');
  const [recipient, setRecipient] = useState('');
  const [unlistedRecipient, setUnlistedRecipient] = useState('');
  const [amount, setAmount] = useState('100000ugnot');
  const [statuteId, setStatuteId] = useState('');
  const [audit, setAudit] = useState<AuditRow | null>(null);
  const [inspectError, setInspectError] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [candidateAttempts, setCandidateAttempts] = useState<CanonicalAttempt[]>([]);
  const [candidateVerified, setCandidateVerified] = useState(false);

  const effectiveClauseId = clauseId.trim() || DEFAULT_COMPILE_CLAUSE_ID;

  const compile = useCallback(async () => {
    setCompiling(true);
    setCompileError('');
    try {
      const result = await postCompile(
        compileRequestBody({ rule, target: realm, func, clauseId: effectiveClauseId, network }),
      );
      setArtifact(result);
      setCandidateAttempts([]);
      setCandidateVerified(false);
      setAttacks(null);
      setRedteamError('');
    } catch (caught) {
      // The artifact that is already on screen stays there: the failure
      // halts in place and offers a Retry.
      setCompileError((caught as Error).message);
    } finally {
      setCompiling(false);
    }
  }, [rule, realm, func, effectiveClauseId, network]);

  const redteam = useCallback(async () => {
    if (!rule.trim()) {
      setRedteamError('write a rule first');
      return;
    }
    setRedteaming(true);
    setRedteamError('');
    try {
      const result = await postRedteam(redteamRequestBody({ rule, target: realm, n: attackCount }));
      setAttacks(result);
    } catch (caught) {
      setRedteamError((caught as Error).message);
    } finally {
      setRedteaming(false);
    }
  }, [rule, realm, attackCount]);

  const dryRun = useCallback(async () => {
    setInspecting(true);
    setInspectError('');
    setAudit(null);
    try {
      const response = await fetch('/api/inspect', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ agentAddr: agentAddr.trim(), action, recipient, amount, statuteId: statuteId.trim() || effectiveClauseId || knownClauseIds[0] || '' }),
      });
      const json = (await response.json()) as { ok?: boolean; result?: AuditRow; error?: string };
      if (!response.ok || !json.ok || !json.result) {
        setInspectError(json.error ?? 'the simulation could not be completed');
        return;
      }
      const row = json.result;
      setAudit(row);

      const candidateResponse = await fetch('/api/candidate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          agentAddr: agentAddr.trim(),
          allowlistedRecipient: recipient.trim(),
          unlistedRecipient: unlistedRecipient.trim(),
        }),
      });
      const candidateJson = (await candidateResponse.json()) as {
        ok?: boolean;
        attempts?: CanonicalAttempt[];
        candidateEvaluated?: boolean;
        error?: string;
      };
      if (!candidateResponse.ok || !candidateJson.ok || !candidateJson.attempts) {
        setCandidateAttempts([]);
        setCandidateVerified(false);
        throw new Error(candidateJson.error ?? 'the canonical candidate evaluation failed');
      }
      setCandidateAttempts(candidateJson.attempts);
      setCandidateVerified(candidateEvaluated(candidateJson.attempts));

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
  }, [agentAddr, action, recipient, unlistedRecipient, amount, statuteId, effectiveClauseId, knownClauseIds, onTrace]);

  const registerArgs = useMemo(
    () =>
      artifact
        ? treasuryRegistrationArgs({
            agentAddr,
            clauseId: effectiveClauseId,
            title: rule.trim().slice(0, 80) || effectiveClauseId,
            gnoSource: artifact.gno,
            params: artifact.params,
          })
        : [],
    [artifact, agentAddr, effectiveClauseId, rule],
  );

  const register = useCallback(() => {
    if (!artifact || registerArgs.length === 0) return;
    openReceipt({
      kind: 'call',
      network,
      rpcUrl: ONYX_RPC_URL,
      gnowebUrl: ONYX_GNOWEB_URL,
      pkgPath: treasuryPackage,
      func: 'RegisterClause',
      args: registerArgs,
      gasFee: '4000ugnot',
      gasWanted: 4_000_000,
      deposit: '0ugnot',
    });
  }, [artifact, registerArgs, treasuryPackage, network, openReceipt]);

  const callPreview = useMemo(() => registrationPreview(registerArgs), [registerArgs]);

  return (
    <section className="sheet" aria-label="Clause composer">
      <div className="sheet-head">
        <div><p className="eyebrow">Composer</p><h2 className="mt-3 font-display text-[26px] leading-tight tracking-[-0.03em]">Draft a new clause</h2></div>
        <span className="stamp stamp-muted">Groq · Onyx</span>
      </div>
      <div className="sheet-body p-6">
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Rule in plain language</span>
          <textarea className="field mt-2 min-h-[110px]" name="rule" value={rule} placeholder="No agent may move more than 1 GNOT out of the treasury in a single crossing." onChange={(event) => setRule(event.target.value)} />
        </label>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="block"><span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Target realm</span><input className="field mt-2" name="target" value={realm} onChange={(event) => setRealm(event.target.value)} /></label>
          <label className="block"><span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Clause ID</span><input className="field mt-2" name="clauseId" value={clauseId} placeholder={DEFAULT_COMPILE_CLAUSE_ID} onChange={(event) => setClauseId(event.target.value)} /></label>
          <label className="block"><span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Function name</span><input className="field mt-2" name="func" value={func} placeholder="MaxSingleOutflow" onChange={(event) => setFunc(event.target.value)} /></label>
          <label className="block"><span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink2)]">Network</span><input className="field mt-2" name="network" value={network} onChange={(event) => setNetwork(event.target.value)} /></label>
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button type="button" className="btn" onClick={() => void compile()} disabled={compiling || rule.trim().length < 8}>{compiling ? 'Compiling…' : 'Compile with Groq'}</button>
          <span className="ledger-mono text-[var(--color-ink2)]">POST /api/compile</span>
        </div>
        {compileError ? <div role="alert" className="mt-5 border-l-2 border-[var(--color-halt)] pl-4"><p className="text-[14px] leading-relaxed">{compileError}</p><button type="button" className="btn btn-ghost mt-3 min-h-[36px] px-4" onClick={() => void compile()}>Retry</button></div> : null}
        <div className="mt-8" data-testid="compiled-clauses">
          <div className="flex gap-4 border-b border-[var(--color-rule)]" role="tablist" aria-label="Compiled clause views">
            {(['predicate', 'redteam'] as const).map((key) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} className="pb-3 font-mono text-[11px] uppercase tracking-[0.16em]" onClick={() => setTab(key)}>{key === 'predicate' ? 'Predicate' : 'Red-team'}</button>
            ))}
          </div>
          {tab === 'predicate' ? (
            <div role="tabpanel" className="pt-5">
              {artifact ? (
                <CompileArtifact result={artifact} />
              ) : (
                <p className="text-[14px] leading-relaxed text-[var(--color-ink2)]">
                  Compile a rule above to see the generated Gno the realm will evaluate.
                </p>
              )}
              <ClauseDryRunPanel agentAddr={agentAddr} action={action} recipient={recipient} unlistedRecipient={unlistedRecipient} amount={amount} statuteId={statuteId} effectiveClauseId={effectiveClauseId} knownClauseIds={knownClauseIds} busy={inspecting} error={inspectError} audit={audit} onAgentAddr={setAgentAddr} onAction={setAction} onRecipient={setRecipient} onUnlistedRecipient={setUnlistedRecipient} onAmount={setAmount} onStatuteId={setStatuteId} onRun={() => void dryRun()} />
              <ClauseRegisterPanel preview={callPreview} onRegister={register} canRegister={Boolean(artifact && agentAddr.trim() && registerArgs.length > 0 && candidateVerified)} evaluationStatus={candidateEvaluationStatus(candidateAttempts, candidateVerified)} />
            </div>
          ) : (
            <div role="tabpanel" className="pt-5">
              <div className="flex flex-wrap items-end gap-4">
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
                <button type="button" className="btn" onClick={() => void redteam()} disabled={redteaming}>
                  {redteaming ? 'Red-teaming…' : 'Red-team this clause'}
                </button>
                <span className="ledger-mono text-[var(--color-ink2)]">POST /api/redteam</span>
              </div>
              {redteamError ? (
                <div role="alert" className="mt-5 border-l-2 border-[var(--color-halt)] pl-4">
                  <p className="text-[14px] leading-relaxed">{redteamError}</p>
                  <button type="button" className="btn btn-ghost mt-3 min-h-[36px] px-4" onClick={() => void redteam()}>Retry</button>
                </div>
              ) : null}
              {attacks ? <RedteamAttacks result={attacks} /> : null}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
