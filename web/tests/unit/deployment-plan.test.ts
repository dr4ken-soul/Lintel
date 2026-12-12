import { describe, expect, it } from 'vitest';
import { clauseSeedCalls, loadDeploymentPlan } from '@/lib/deployment';

describe('the deployment plan', () => {
  it('resolves package paths from the manifest when it is readable', () => {
    const plan = loadDeploymentPlan();
    expect(plan.policyPackage.length).toBeGreaterThan(0);
    expect(plan.treasuryPackage.length).toBeGreaterThan(0);
    expect(plan.purePackage.length).toBeGreaterThan(0);
    expect(plan.rpcUrl.length).toBeGreaterThan(0);
    expect(plan.chainId.length).toBeGreaterThan(0);
  });

  it('reports where the paths came from', () => {
    const plan = loadDeploymentPlan();
    expect(['manifest', 'environment']).toContain(plan.source);
    if (plan.source === 'environment') expect(plan.reason.length).toBeGreaterThan(0);
  });

  it('names the environment variables that overrode the manifest', () => {
    const plan = loadDeploymentPlan({
      GNO_RPC_URL: 'http://127.0.0.1:4444',
    } as unknown as NodeJS.ProcessEnv);
    expect(plan.overrides).toContain('GNO_RPC_URL');
    expect(plan.rpcUrl).toBe('http://127.0.0.1:4444');
  });

  it('falls back to the manifest when the environment says nothing', () => {
    const plan = loadDeploymentPlan({} as unknown as NodeJS.ProcessEnv);
    expect(plan.rpcUrl.length).toBeGreaterThan(0);
    expect(plan.overrides).toEqual([]);
  });

  it('reports the committed manifest as pending package approval', () => {
    const plan = loadDeploymentPlan();
    expect(plan.deploymentStatus).toBe('pending-approval');
    expect(plan.manifest?.status).toBe('pending-approval');
  });

  it('does not claim an environment source when neither manifest nor environment has package paths', () => {
    const plan = loadDeploymentPlan({} as unknown as NodeJS.ProcessEnv);
    expect(plan.source).toBe('manifest');
    expect(plan.deploymentStatus).toBe('pending-approval');
  });

  it('keeps only the clause registration calls', () => {
    const calls = clauseSeedCalls([
      {
        label: 'statute:cap',
        kind: 'statute',
        pkgpath: 'gno.land/r/deployer/lintel',
        func: 'RegisterClause',
        args: ['cap', 'MaxSingleOutflow', '1000000ugnot'],
      },
      {
        label: 'receipt:allowed',
        kind: 'receipt-allowed',
        pkgpath: 'gno.land/r/deployer/lintel',
        func: 'CheckAndRecord',
        args: ['AgentPayout'],
      },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.func).toBe('RegisterClause');
  });
});
