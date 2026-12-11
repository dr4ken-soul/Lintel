import { describe, expect, it } from 'vitest';
import {
  buildDryRunActionExpression,
  buildSimulateCandidateClauseExpression,
  buildSimulateCheckExpression,
  buildSimulateCheckWithSpentExpression,
} from '@/lib/realm-calls';

describe('realm call expressions', () => {
  it('uses the current six-argument policy SimulateCheck contract', () => {
    expect(
      buildSimulateCheckExpression(
        'gno.land/r/deployer/treasury',
        'g1agent',
        'AgentPayout',
        'g1recipient',
        400000,
        2000000,
      ),
    ).toBe(
      'SimulateCheck("gno.land/r/deployer/treasury","g1agent","AgentPayout","g1recipient",400000,2000000)',
    );
  });

  it('uses the window-spent policy contract', () => {
    expect(
      buildSimulateCheckWithSpentExpression(
        'gno.land/r/deployer/treasury',
        'g1agent',
        'AgentPayout',
        'g1recipient',
        400000,
        2000000,
        800000,
      ),
    ).toBe(
      'SimulateCheckWithSpent("gno.land/r/deployer/treasury","g1agent","AgentPayout","g1recipient",400000,2000000,800000)',
    );
  });

  it('uses the candidate-clause policy contract', () => {
    expect(
      buildSimulateCandidateClauseExpression(
        'gno.land/r/deployer/treasury',
        'g1agent',
        'AgentPayout',
        'g1recipient',
        400000,
        2000000,
        800000,
      ),
    ).toBe(
      'SimulateCandidateClause("gno.land/r/deployer/treasury","g1agent","AgentPayout","g1recipient",400000,2000000,800000)',
    );
  });

  it('uses the five-argument treasury DryRunAction contract', () => {
    expect(buildDryRunActionExpression('g1agent', 'AgentPayout', 'g1recipient', 400000, 'memo')).toBe(
      'DryRunAction("g1agent","AgentPayout","g1recipient",400000,"memo")',
    );
  });
});
