import { describe, expect, it } from 'vitest';
import {
  buildDryRunExpression,
  buildSimulateExpression,
  gnoString,
  parseAmount,
  parseAuditRows,
  parseOperationalVerdicts,
  parseTreasuryRender,
} from '@/lib/onyx/live';

describe('the crossing simulator helpers', () => {
  it('parses an amount the way the realm does', () => {
    expect(parseAmount('100000ugnot')).toBe(100000);
    expect(parseAmount(' 100000 ')).toBe(100000);
    expect(parseAmount('0')).toBeNull();
    expect(parseAmount('-1')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
  });

  it('escapes a string for a Gno literal', () => {
    expect(gnoString('a"b')).toBe('"a\\"b"');
  });

  it('builds the expressions the realms expose', () => {
    expect(buildSimulateExpression('AgentPayout', 'g1abc', 1000)).toBe(
      'SimulateCheck("AgentPayout","g1abc",1000)',
    );
    expect(buildDryRunExpression('AgentPayout', 'g1abc', 1000)).toBe(
      'DryRunAction("AgentPayout","g1abc",1000)',
    );
  });

  it('parses the audit rows the policy realm prints', () => {
    const payload =
      '[clause=single-outflow-cap|kind=MaxSingleOutflow|result=ALLOWED|code=|reason=amount is within the cap]';
    const rows = parseAuditRows(payload);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({
      clause: 'single-outflow-cap',
      kind: 'MaxSingleOutflow',
      result: 'ALLOWED',
      code: '',
      reason: 'amount is within the cap',
    });
  });

  it('finds a halted row inside a larger payload', () => {
    const rows = parseAuditRows(
      'clause=cap|kind=MaxSingleOutflow|result=ALLOWED|code=|reason=ok ' +
        'clause=allow|kind=RecipientAllowlist|result=HALTED|code=UNLISTED_RECIPIENT|reason=recipient g1x is not on the allowlist',
    );
    expect(rows).toHaveLength(2);
    expect(rows[1]?.result).toBe('HALTED');
    expect(rows[1]?.code).toBe('UNLISTED_RECIPIENT');
  });

  it('returns no rows when the realm printed none', () => {
    expect(parseAuditRows('nothing here')).toEqual([]);
  });

  it('parses the operational verdicts the treasury realm prints', () => {
    const payload = JSON.stringify({
      action: 'AgentPayout',
      recipient: 'g1abc',
      amount: '1000ugnot',
      verdicts: [
        {
          clause: 'authorized-callers',
          kind: 'RealmHopAllowlist',
          allowed: true,
          code: '',
          reason: 'realm may cross the gate',
        },
      ],
    });
    const verdicts = parseOperationalVerdicts(payload);
    expect(verdicts).toHaveLength(1);
    expect(verdicts[0]?.allowed).toBe(true);
  });

  it('returns no operational verdict for an unusable document', () => {
    expect(parseOperationalVerdicts('not json')).toEqual([]);
  });
});

describe('the treasury render parser', () => {
  it('reads the balances and counters from the rendered page', () => {
    const rendered = `# Lintel vault

## Balances
- total: 5000000ugnot
- available: 4000000ugnot
- reserve: 1000000ugnot

## Operational policy
- max single outflow: 1000000ugnot
- reserve floor: 500000ugnot
- allowed callers: gno.land/r/deployer/lintel
- blocked functions: AgentRebalance

## Counters
- deposits: 4
- payouts: 2
`;
    const parsed = parseTreasuryRender(rendered);
    expect(parsed.deposits).toBe(4);
    expect(parsed.payouts).toBe(2);
    expect(parsed.availableUgnot).toBe('4000000ugnot');
    expect(parsed.reserveUgnot).toBe('1000000ugnot');
    expect(parsed.maxSingleOutflow).toBe('1000000ugnot');
    expect(parsed.allowedCallers).toEqual(['gno.land/r/deployer/lintel']);
    expect(parsed.blockedFunctions).toEqual(['AgentRebalance']);
  });

  it('leaves a field empty when the render does not carry it', () => {
    const parsed = parseTreasuryRender('# Lintel vault\n');
    expect(parsed.deposits).toBeNull();
    expect(parsed.payouts).toBeNull();
    expect(parsed.allowedCallers).toEqual([]);
  });
});
