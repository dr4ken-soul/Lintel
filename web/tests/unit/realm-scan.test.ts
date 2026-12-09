import { describe, expect, it } from 'vitest';
import {
  buildCrossingMatrix,
  isRealmPath,
  parseFileList,
  parseFunctionSignatures,
  parseRealmImports,
  sha256Hex,
} from '@/lib/inspect/scan';

describe('the realm scanner helpers', () => {
  it('accepts only realm paths', () => {
    expect(isRealmPath('gno.land/r/deployer/lintel')).toBe(true);
    expect(isRealmPath('gno.land/p/deployer/lintel')).toBe(false);
    expect(isRealmPath('not a path')).toBe(false);
  });

  it('parses the vm/qfuncs payload', () => {
    const functions = parseFunctionSignatures([
      {
        FuncName: 'CheckAndRecord',
        Params: [
          { Name: 'cur', Type: '.uverse.realm', Value: '' },
          { Name: 'action', Type: 'string', Value: '' },
        ],
        Results: [{ Name: '', Type: 'lintel.Receipt', Value: '' }],
      },
      { FuncName: 'GetStatsJSON', Params: [], Results: [{ Name: '', Type: 'string', Value: '' }] },
    ]);

    expect(functions).toHaveLength(2);
    expect(functions[0]?.crossing).toBe(true);
    expect(functions[1]?.crossing).toBe(false);
  });

  it('returns an empty function list for an unusable payload', () => {
    expect(parseFunctionSignatures(null)).toEqual([]);
    expect(parseFunctionSignatures({})).toEqual([]);
  });

  it('parses the vm/qfile file list', () => {
    expect(parseFileList('lintel.gno\ngnomod.toml\n\n')).toEqual(['lintel.gno', 'gnomod.toml']);
  });

  it('hashes the exact bytes it was given', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('finds the realm imports of a source file', () => {
    const source = `package lintel

import (
  "strconv"
  "strings"

  core "gno.land/p/deployer/lintel"
  "gno.land/r/deployer/treasury"
)
`;
    const bindings = parseRealmImports(source);
    expect(bindings.map((binding) => binding.realm)).toContain('gno.land/r/deployer/treasury');
  });

  it('maps cross-realm calls to the function that makes them', () => {
    const source = `package lintel

import "gno.land/r/deployer/treasury"

func checkAndRecord() int64 {
  return treasury.Total()
}
`;
    const edges = buildCrossingMatrix([{ name: 'lintel.gno', source }]);
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({
      caller: 'checkAndRecord',
      targetRealm: 'gno.land/r/deployer/treasury',
      targetFunction: 'Total',
    });
  });

  it('reports no edge when a file imports no realm', () => {
    const edges = buildCrossingMatrix([
      { name: 'lintel.gno', source: 'package lintel\n\nfunc f() int64 { return 1 }\n' },
    ]);
    expect(edges).toEqual([]);
  });
});
