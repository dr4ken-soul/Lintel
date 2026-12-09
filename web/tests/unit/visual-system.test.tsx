import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CrossingLedger } from '@/components/crossing-ledger';
import { StatuteSheet } from '@/components/statute-sheet';

describe('Living Statute Sheet', () => {
  it('renders each clause as an indexed row with its armed state', () => {
    const html = renderToStaticMarkup(
      <StatuteSheet
        title="Single Outflow Cap"
        subtitle="No single agent action may move more than 1 GNOT."
        status="live"
        statusLabel="Armed on Onyx"
        clauses={[
          { id: 'single-outflow-cap', kind: 'MaxSingleOutflow', param: '1000000ugnot', enabled: true },
          { id: 'recipient-allowlist', kind: 'RecipientAllowlist', param: 'gno.land/r/deployer/treasury', enabled: false },
        ]}
        meta={[{ label: 'Halt code', value: 'MAX_SINGLE_OUTFLOW_EXCEEDED' }]}
      />,
    );

    expect(html).toContain('sheet-title');
    expect(html).toContain('MaxSingleOutflow');
    expect(html).toContain('1000000ugnot');
    expect(html).toContain('Armed on Onyx');
    expect(html).toContain('Dormant');
    expect(html).toContain('MAX_SINGLE_OUTFLOW_EXCEEDED');
  });
});

describe('Customs Crossing Ledger', () => {
  it('stamps the verdict on every crossing row', () => {
    const html = renderToStaticMarkup(
      <CrossingLedger
        receipts={[
          {
            id: '1',
            action: 'AgentPayout',
            amount: '100000ugnot',
            recipient: 'gno.land/r/deployer/treasury',
            verdict: 'ALLOWED',
            clause: 'single-outflow-cap',
            reason: '',
            height: 42,
          },
          {
            id: '2',
            action: 'AgentPayout',
            amount: '9000000ugnot',
            recipient: 'g1unlisted',
            verdict: 'HALTED',
            clause: 'recipient-allowlist',
            reason: 'recipient is not on the allowlist',
            height: 43,
          },
        ]}
      />,
    );

    expect(html).toContain('ALLOWED');
    expect(html).toContain('HALTED');
    expect(html).toContain('recipient is not on the allowlist');
    expect(html).toContain('data-verdict="ALLOWED"');
    expect(html).toContain('data-verdict="HALTED"');
  });

  it('states the empty reason rather than rendering a clean-looking ledger', () => {
    const html = renderToStaticMarkup(<CrossingLedger receipts={[]} emptyMessage="No crossing has been recorded yet." />);
    expect(html).toContain('No crossing has been recorded yet.');
    expect(html).not.toContain('data-verdict');
  });
});
