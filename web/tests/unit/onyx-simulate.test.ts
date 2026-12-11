import { describe, expect, it } from 'vitest';
import { simulateCrossing } from '@/lib/onyx/live';

function rpcWith(
  policyPayload: string | Error,
  treasuryPayload: string | Error,
): { qeval: (pkg: string, expression: string) => Promise<string> } {
  return {
    async qeval(pkg: string) {
      const payload = pkg.includes('treasury') ? treasuryPayload : policyPayload;
      if (payload instanceof Error) throw payload;
      return payload;
    },
  };
}

const input = {
  action: 'AgentPayout',
  recipient: 'g1recipient',
  amount: 400000,
  agentAddr: 'g1agent',
  vaultBalanceBefore: 2000000,
  argExtra: '',
};

describe('simulateCrossing', () => {
  it('halts an operational refusal using the treasury top-level verdict', async () => {
    const result = await simulateCrossing(
      rpcWith(
        'clause=cap|kind=AmountLimit|result=ALLOWED|code=|reason=ok',
        JSON.stringify({ allowed: false, code: 'RESERVE_FLOOR_BREACH', reason: 'reserve too low' }),
      ),
      'gno.land/r/deployer/lintel',
      'gno.land/r/deployer/treasury',
      input,
    );

    expect(result.verdict).toBe('HALTED');
    expect(result.code).toBe('RESERVE_FLOOR_BREACH');
    expect(result.reason).toBe('reserve too low');
  });

  it('is unknown when the operational query fails', async () => {
    const result = await simulateCrossing(
      rpcWith('clause=cap|kind=AmountLimit|result=ALLOWED|code=|reason=ok', new Error('RPC unavailable')),
      'gno.land/r/deployer/lintel',
      'gno.land/r/deployer/treasury',
      input,
    );

    expect(result.verdict).toBe('UNKNOWN');
    expect(result.errorCode).toBe('RPC_QUERY_FAILED');
  });

  it('never allows when the operational document says allowed=false', async () => {
    const result = await simulateCrossing(
      rpcWith(
        'clause=cap|kind=AmountLimit|result=ALLOWED|code=|reason=ok',
        JSON.stringify({ allowed: false, code: 'MAX_SINGLE_OUTFLOW_EXCEEDED', reason: 'too large' }),
      ),
      'gno.land/r/deployer/lintel',
      'gno.land/r/deployer/treasury',
      input,
    );

    expect(result.verdict).not.toBe('ALLOWED');
    expect(result.verdict).toBe('HALTED');
  });
});
