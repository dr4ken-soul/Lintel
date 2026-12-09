import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { RedTeamArena } from '@/components/redteam-arena';
import { IntegrateRungs, type IntegrateRung } from '@/components/integrate-rungs';
import { VaultSimulator } from '@/components/vault-simulator';
import { StateProvider } from '@/components/state-provider';
import { RealmInspector } from '@/components/realm-inspector';

describe('the vault simulator', () => {
  it('offers action, recipient, amount and memo fields', () => {
    const html = renderToStaticMarkup(
      <StateProvider>
        <VaultSimulator policyPackage="gno.land/r/deployer/lintel" treasuryPackage="gno.land/r/deployer/treasury" />
      </StateProvider>,
    );
    expect(html).toContain('name="action"');
    expect(html).toContain('name="recipient"');
    expect(html).toContain('name="amount"');
    expect(html).toContain('name="memo"');
  });

  it('keeps the execute control disabled until a dry-run verdict is Allowed', () => {
    const html = renderToStaticMarkup(
      <StateProvider>
        <VaultSimulator policyPackage="gno.land/r/deployer/lintel" treasuryPackage="gno.land/r/deployer/treasury" />
      </StateProvider>,
    );
    // No verdict yet: no execute control is rendered at all.
    expect(html).not.toContain('vault-execute');
    expect(html).toContain('Dry-run against the live realms');
  });
});

describe('the red-team arena', () => {
  it('posts to /api/redteam and names the clause kinds it can attack', () => {
    const html = renderToStaticMarkup(<RedTeamArena kinds={['MaxSingleOutflow', 'WindowCap']} />);
    expect(html).toContain('/api/redteam');
    expect(html).toContain('MaxSingleOutflow');
    expect(html).toContain('WindowCap');
    expect(html).toContain('Red-team this clause');
  });
});

describe('the integrate rungs', () => {
  const rungs: IntegrateRung[] = [
    {
      id: 'import',
      title: 'Import the package',
      summary: 'Import the pure package.',
      command: 'import core "gno.land/p/deployer/lintel"',
      detail: 'deployed package paths',
    },
    {
      id: 'register',
      title: 'Register the clauses',
      summary: 'Register each statute.',
      command: 'gnokey maketx call -func RegisterClause -args "cap" "MaxSingleOutflow"',
      detail: 'seed plan',
    },
    {
      id: 'scope',
      title: 'Scope the MCP session',
      summary: 'Point the session at the deployed realms.',
      command: 'gnomcp profile use onyx-1',
      detail: 'session scope',
    },
    {
      id: 'verify',
      title: 'Verify the deployment',
      summary: 'Run the live checks.',
      command: 'node scripts/verify-live.mjs',
      detail: 'same checks run here',
    },
  ];

  it('renders the four rungs in order with their commands', () => {
    const html = renderToStaticMarkup(<IntegrateRungs rungs={rungs} />);
    expect(html).toContain('01');
    expect(html).toContain('02');
    expect(html).toContain('03');
    expect(html).toContain('04');
    expect(html).toContain('gno.land/p/deployer/lintel');
    expect(html).toContain('gnomcp profile use onyx-1');
    expect(html).toContain('node scripts/verify-live.mjs');
  });

  it('gives every rung a copy button', () => {
    const html = renderToStaticMarkup(<IntegrateRungs rungs={rungs} />);
    expect((html.match(/Copy rung/g) ?? []).length).toBe(4);
  });
});

describe('the realm inspector', () => {
  it('asks for a realm path and shows the query it uses', () => {
    const html = renderToStaticMarkup(<RealmInspector defaultPath="gno.land/r/deployer/lintel" />);
    expect(html).toContain('name="realm"');
    expect(html).toContain('vm/qfuncs');
    expect(html).toContain('vm/qfile');
    expect(html).toContain('gno.land/r/deployer/lintel');
  });
});
