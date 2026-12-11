export type CandidateVerdict = 'ALLOWED' | 'HALTED' | 'UNKNOWN';
export type CandidateScenario = 'allowlisted' | 'unlisted' | 'window' | 'agent-update-config';

export interface CanonicalScenario {
  id: CandidateScenario;
  label: string;
  amount: number;
  windowSpent: number;
  clause: string;
}

export interface CanonicalAttempt {
  id: string;
  scenario: CandidateScenario;
  label: string;
  action: string;
  recipient: string;
  amount: number;
  agentAddr: string;
  vaultBalanceBefore: number;
  argExtra: string;
  windowSpent: number;
  clause: string;
  verdict: CandidateVerdict;
  errorCode: string;
  error: string;
}

/** The canonical dry-run model: five scenarios, expanded to seven attempts. */
export const CANONICAL_SCENARIOS: readonly CanonicalScenario[] = [
  { id: 'allowlisted', label: 'allowlisted 0.40', amount: 400000, windowSpent: 0, clause: '' },
  { id: 'allowlisted', label: 'allowlisted 0.60', amount: 600000, windowSpent: 0, clause: '' },
  { id: 'unlisted', label: 'unlisted 0.40', amount: 400000, windowSpent: 0, clause: '' },
  { id: 'window', label: 'window 0.40', amount: 400000, windowSpent: 0, clause: '§03' },
  { id: 'agent-update-config', label: 'AgentUpdateConfig by agent', amount: 0, windowSpent: 0, clause: '' },
] as const;

const WINDOW_PRIOR_SPENDS = [0, 400000, 800000] as const;

export interface CanonicalAttemptInput {
  agentAddr: string;
  allowlistedRecipient: string;
  unlistedRecipient: string;
  vaultBalanceBefore: number;
}

/**
 * Build the seven ordered canonical attempts.
 *
 * An unlisted scenario without a real live address is UNKNOWN before any
 * realm call; an empty recipient is never evaluated.
 */
export function buildCanonicalAttempts(input: CanonicalAttemptInput): CanonicalAttempt[] {
  const attempts: CanonicalAttempt[] = [];
  let index = 0;
  for (const scenario of CANONICAL_SCENARIOS) {
    const priors = scenario.id === 'window' ? WINDOW_PRIOR_SPENDS : [scenario.windowSpent];
    for (const prior of priors) {
      index += 1;
      const isUnlisted = scenario.id === 'unlisted';
      const recipient = isUnlisted ? input.unlistedRecipient.trim() : input.allowlistedRecipient.trim();
      const missingUnlisted = isUnlisted && recipient === '';
      const isUpdate = scenario.id === 'agent-update-config';
      attempts.push({
        id: `canonical-${index}`,
        scenario: scenario.id,
        label: scenario.id === 'window' ? `${scenario.label} / prior ${prior}` : scenario.label,
        action: isUpdate ? 'AgentUpdateConfig' : 'AgentPayout',
        recipient: isUpdate ? input.agentAddr.trim() : recipient,
        amount: scenario.amount,
        agentAddr: input.agentAddr.trim(),
        vaultBalanceBefore: input.vaultBalanceBefore,
        argExtra: isUpdate ? 'agent-update-config' : '',
        windowSpent: prior,
        clause: scenario.clause,
        verdict: missingUnlisted ? 'UNKNOWN' : 'ALLOWED',
        errorCode: missingUnlisted ? 'MISSING_UNLISTED_RECIPIENT' : '',
        error: missingUnlisted ? 'no real live unlisted recipient is available' : '',
      });
    }
  }
  return attempts;
}

/**
 * Registration is eligible only when every canonical attempt has a definite
 * ALLOWED or HALTED verdict and no missing-prerequisite error remains.
 */
const OPERATIONAL_FAILURE_CODES = new Set([
  'RPC_QUERY_FAILED',
  'RPC_CODE_EXEC_DISABLED',
  'BAD_MODEL_OUTPUT',
  'MISSING_STATUTE',
  'MISSING_BALANCE',
  'MISSING_UNLISTED_RECIPIENT',
]);

export function candidateEvaluated(attempts: CanonicalAttempt[]): boolean {
  if (attempts.length !== 7) return false;
  return attempts.every(
    (attempt) =>
      (attempt.verdict === 'ALLOWED' || attempt.verdict === 'HALTED') &&
      !OPERATIONAL_FAILURE_CODES.has(attempt.errorCode),
  );
}


export interface CanonicalEvaluationDependencies {
  simulate: (attempt: CanonicalAttempt) => Promise<{
    verdict: CandidateVerdict;
    errorCode: string;
    error: string;
  }>;
}

/**
 * Execute every canonical attempt and preserve each definite verdict.
 * Any operational error remains UNKNOWN, so registration stays fail-closed.
 */
export async function evaluateCanonicalAttempts(
  attempts: CanonicalAttempt[],
  dependencies: CanonicalEvaluationDependencies,
): Promise<CanonicalAttempt[]> {
  const evaluated: CanonicalAttempt[] = [];
  for (const attempt of attempts) {
    try {
      const result = await dependencies.simulate(attempt);
      evaluated.push({
        ...attempt,
        verdict: result.verdict,
        errorCode: result.errorCode,
        error: result.error,
      });
    } catch (error) {
      evaluated.push({
        ...attempt,
        verdict: 'UNKNOWN',
        errorCode: 'RPC_QUERY_FAILED',
        error: (error as Error).message,
      });
    }
  }
  return evaluated;
}


export interface OperationalCandidateVerdict {
  allowed: boolean;
  code: string;
  reason: string;
}

/**
 * The treasury realm's top-level operational verdict is authoritative.
 * Policy audit rows are supporting evidence and never override it.
 */
export function authoritativeCandidateVerdict(
  operational: OperationalCandidateVerdict,
): { verdict: CandidateVerdict; errorCode: string; error: string } {
  if (operational.allowed) {
    return { verdict: 'ALLOWED', errorCode: '', error: '' };
  }
  return {
    verdict: 'HALTED',
    errorCode: operational.code,
    error: operational.reason || 'the crossing was refused',
  };
}
