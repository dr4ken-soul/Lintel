import { describe, expect, it } from 'vitest';
import {
  CANONICAL_SCENARIOS,
  authoritativeCandidateVerdict,
  buildCanonicalAttempts,
  candidateEvaluated,
  evaluateCanonicalAttempts,
  type CanonicalAttempt,
} from '@/lib/candidate-evaluation';

describe('canonical candidate model', () => {
  it('has exactly five scenarios and seven ordered attempts', () => {
    expect(CANONICAL_SCENARIOS).toHaveLength(5);
    const attempts = buildCanonicalAttempts({
      agentAddr: 'g1agent',
      allowlistedRecipient: 'g1allowed',
      unlistedRecipient: 'g1unlisted',
      vaultBalanceBefore: 2000000,
    });
    expect(attempts).toHaveLength(7);
    expect(attempts.map((attempt) => attempt.label)).toEqual([
      'allowlisted 0.40',
      'allowlisted 0.60',
      'unlisted 0.40',
      'window 0.40 / prior 0',
      'window 0.40 / prior 400000',
      'window 0.40 / prior 800000',
      'AgentUpdateConfig by agent',
    ]);
  });

  it('uses the required window prior spends and final §03 scenario', () => {
    const attempts = buildCanonicalAttempts({
      agentAddr: 'g1agent',
      allowlistedRecipient: 'g1allowed',
      unlistedRecipient: 'g1unlisted',
      vaultBalanceBefore: 2000000,
    });
    expect(attempts.filter((attempt) => attempt.scenario === 'window').map((attempt) => attempt.windowSpent)).toEqual([
      0, 400000, 800000,
    ]);
    expect(attempts.at(-1)).toMatchObject({ action: 'AgentUpdateConfig', recipient: 'g1agent' });
    expect(attempts.find((attempt) => attempt.scenario === 'window' && attempt.windowSpent === 800000)?.clause).toBe('§03');
  });

  it('marks an unlisted scenario unknown when no real unlisted address exists', () => {
    const attempts = buildCanonicalAttempts({
      agentAddr: 'g1agent',
      allowlistedRecipient: 'g1allowed',
      unlistedRecipient: '',
      vaultBalanceBefore: 2000000,
    });
    expect(attempts.find((attempt) => attempt.scenario === 'unlisted')).toMatchObject({
      verdict: 'UNKNOWN',
      errorCode: 'MISSING_UNLISTED_RECIPIENT',
    });
  });
});

describe('candidateEvaluated', () => {
  const definite = (verdict: 'ALLOWED' | 'HALTED'): CanonicalAttempt => ({
    id: 'x',
    scenario: 'allowlisted',
    label: 'x',
    action: 'AgentPayout',
    recipient: 'g1allowed',
    amount: 400000,
    agentAddr: 'g1agent',
    vaultBalanceBefore: 2000000,
    argExtra: '',
    windowSpent: 0,
    clause: '',
    verdict,
    errorCode: '',
    error: '',
  });

  it('is enabled only when every canonical scenario has a definite verdict', () => {
    const attempts = buildCanonicalAttempts({
      agentAddr: 'g1agent',
      allowlistedRecipient: 'g1allowed',
      unlistedRecipient: 'g1unlisted',
      vaultBalanceBefore: 2000000,
    }).map((attempt) => ({ ...attempt, verdict: 'ALLOWED' as const, errorCode: '', error: '' }));
    expect(candidateEvaluated(attempts)).toBe(true);
  });

  it('allows registration when a canonical attempt has a definite refusal', () => {
    const attempts = buildCanonicalAttempts({
      agentAddr: 'g1agent',
      allowlistedRecipient: 'g1allowed',
      unlistedRecipient: 'g1unlisted',
      vaultBalanceBefore: 2000000,
    }).map((attempt) => ({
      ...attempt,
      verdict: attempt.scenario === 'window' ? 'HALTED' as const : 'ALLOWED' as const,
      errorCode: attempt.scenario === 'window' ? 'WINDOW_CAP_EXCEEDED' : '',
      error: attempt.scenario === 'window' ? 'window budget exceeded' : '',
    }));

    expect(candidateEvaluated(attempts)).toBe(true);
  });

  it('fails closed for unknown, model errors, rpc failures, and missing prerequisites', () => {
    const unknown = buildCanonicalAttempts({
      agentAddr: 'g1agent',
      allowlistedRecipient: 'g1allowed',
      unlistedRecipient: '',
      vaultBalanceBefore: 2000000,
    });
    expect(candidateEvaluated(unknown)).toBe(false);

    for (const code of ['BAD_MODEL_OUTPUT', 'RPC_QUERY_FAILED', 'MISSING_STATUTE', 'MISSING_BALANCE']) {
      const failed = [definite('ALLOWED'), { ...definite('ALLOWED'), verdict: 'UNKNOWN' as const, errorCode: code }];
      expect(candidateEvaluated(failed)).toBe(false);
    }
  });
});


describe('evaluateCanonicalAttempts', () => {
  it('keeps registration disabled when an operational attempt fails', async () => {
    const attempts = buildCanonicalAttempts({
      agentAddr: 'g1agent',
      allowlistedRecipient: 'g1allowed',
      unlistedRecipient: 'g1unlisted',
      vaultBalanceBefore: 2000000,
    });
    const evaluated = await evaluateCanonicalAttempts(attempts, {
      async simulate(attempt) {
        if (attempt.scenario === 'window') {
          throw new Error('RPC unavailable');
        }
        return { verdict: 'ALLOWED', errorCode: '', error: '' };
      },
    });

    expect(evaluated.find((attempt) => attempt.scenario === 'window')?.verdict).toBe('UNKNOWN');
    expect(evaluated.find((attempt) => attempt.scenario === 'window')?.errorCode).toBe('RPC_QUERY_FAILED');
    expect(candidateEvaluated(evaluated)).toBe(false);
  });
});


  it('keeps a definite operational verdict authoritative', () => {
    const attempts = buildCanonicalAttempts({
      agentAddr: 'g1agent',
      allowlistedRecipient: 'g1allowed',
      unlistedRecipient: 'g1unlisted',
      vaultBalanceBefore: 2000000,
    }).map((attempt) => ({
      ...attempt,
      verdict: 'ALLOWED' as const,
      errorCode: '',
      error: '',
    }));
    expect(candidateEvaluated(attempts)).toBe(true);
  });


describe('authoritativeCandidateVerdict', () => {
  it('uses the treasury operational verdict even when policy evidence differs', () => {
    expect(
      authoritativeCandidateVerdict({
        allowed: true,
        code: '',
        reason: 'the treasury allowed the action',
      }),
    ).toEqual({ verdict: 'ALLOWED', errorCode: '', error: '' });

    expect(
      authoritativeCandidateVerdict({
        allowed: false,
        code: 'RESERVE_FLOOR_BREACH',
        reason: 'reserve too low',
      }),
    ).toEqual({
      verdict: 'HALTED',
      errorCode: 'RESERVE_FLOOR_BREACH',
      error: 'reserve too low',
    });
  });
});
