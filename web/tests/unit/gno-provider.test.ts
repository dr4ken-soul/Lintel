import { describe, expect, it } from 'vitest';
import { buildRenderRequest, renderPathFor } from '@/lib/gno/provider';

describe('renderPathFor', () => {
  it('builds the qrender target for a package', () => {
    expect(renderPathFor('gno.land/r/deployer/lintel')).toBe('gno.land/r/deployer/lintel:');
  });

  it('builds the qrender target for a sub-path', () => {
    expect(renderPathFor('gno.land/r/deployer/lintel', 'statute')).toBe('gno.land/r/deployer/lintel:statute');
  });
});

describe('buildRenderRequest', () => {
  it('returns the abci_query body for a render call', () => {
    const request = buildRenderRequest('gno.land/r/deployer/lintel', 'statute');
    expect(request.method).toBe('abci_query');
    expect(request.path).toBe('vm/qrender');
    expect(Buffer.from(request.data, 'base64').toString('utf8')).toBe('gno.land/r/deployer/lintel:statute');
  });
});
