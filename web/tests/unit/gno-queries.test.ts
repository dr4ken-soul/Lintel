import { describe, expect, it } from 'vitest';
import { parseJsonPayload, normalizeStatutes, normalizeReceipts, normalizeStats } from '@/lib/gno/queries';

describe('parseJsonPayload', () => {
  it('parses a JSON object payload', () => {
    expect(parseJsonPayload('{"ok":true}')).toEqual({ ok: true });
  });

  it('returns null for an empty payload', () => {
    expect(parseJsonPayload('')).toBeNull();
  });

  it('returns null for a non-JSON payload', () => {
    expect(parseJsonPayload('not json')).toBeNull();
  });
});

describe('normalizeStatutes', () => {
  it('maps the realm clause list into statute records', () => {
    const result = normalizeStatutes({
      clauses: [
        { id: 'single-outflow-cap', kind: 'MaxSingleOutflow', param: '1000000ugnot', enabled: true },
        { id: 'recipient-allowlist', kind: 'RecipientAllowlist', param: 'g1lintel', enabled: false },
      ],
    });

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      id: 'single-outflow-cap',
      kind: 'MaxSingleOutflow',
      param: '1000000ugnot',
      enabled: true,
    });
    expect(result[1]?.enabled).toBe(false);
  });

  it('tolerates an array payload and missing fields', () => {
    const result = normalizeStatutes([{ id: 'window-rate-cap', kind: 'WindowCap' }]);
    expect(result[0]).toMatchObject({ id: 'window-rate-cap', kind: 'WindowCap', param: '', enabled: false });
  });

  it('returns an empty list for an unusable payload', () => {
    expect(normalizeStatutes(null)).toEqual([]);
  });
});

describe('normalizeReceipts', () => {
  it('maps receipts with verdict and reason', () => {
    const result = normalizeReceipts({
      receipts: [
        {
          id: 1,
          action: 'AgentPayout',
          amount: '100000ugnot',
          recipient: 'g1linteltreasury',
          verdict: 'ALLOWED',
          clause: 'single-outflow-cap',
          reason: '',
          height: 42,
        },
      ],
    });

    expect(result[0]).toMatchObject({
      id: '1',
      action: 'AgentPayout',
      amount: '100000ugnot',
      verdict: 'ALLOWED',
      height: 42,
    });
  });

  it('defaults an unknown verdict to HALTED so a ledger never shows a silent pass', () => {
    const result = normalizeReceipts({ receipts: [{ id: 2, action: 'AgentPayout', verdict: 'weird' }] });
    expect(result[0]?.verdict).toBe('HALTED');
  });
});

describe('normalizeStats', () => {
  it('reads counters from the realm stats payload', () => {
    const stats = normalizeStats({ checks: 12, allowed: 9, halted: 3, breakerTripped: true, windowSeconds: 60 });
    expect(stats).toEqual({ checks: 12, allowed: 9, halted: 3, breakerTripped: true, windowSeconds: 60 });
  });

  it('returns unknown counters for a missing payload', () => {
    expect(normalizeStats(null)).toEqual({ checks: null, allowed: null, halted: null, breakerTripped: null, windowSeconds: null });
  });
});
