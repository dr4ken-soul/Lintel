import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { HERO_LEAD, HERO_PROOF, HomeHero } from '@/components/home-hero';
import { LivingStatuteLedger } from '@/components/statute-explorer';
import { CrossingTraceRail } from '@/components/crossing-ledger';
import { paramsFor, predicateSource, ruleText } from '@/components/clause-predicate';

describe('approved home copy', () => {
  it('states the approved lead and proof verbatim', () => {
    expect(HERO_LEAD).toBe(
      'Session caps limit how much an agent can spend. Lintel governs what its code is allowed to do.',
    );
    expect(HERO_PROOF).toBe(
      'Write a plain-language rule, compile it into deterministic Gno, and halt any crossing call that violates it on Onyx.',
    );
  });

  it('renders the lead as the left-aligned h1 and the proof as supporting copy', () => {
    const html = renderToStaticMarkup(<HomeHero />);
    expect(html).toContain(HERO_LEAD);
    expect(html).toContain(HERO_PROOF);
    expect(html).toMatch(/<h1[^>]*text-left[^>]*>/);
    expect(html).toMatch(/<p[^>]*text-left[^>]*>/);
  });
});

describe('Living Statute Ledger', () => {
  const clauses = [
    { id: 'single-outflow-cap', kind: 'MaxSingleOutflow', param: '1000000ugnot', enabled: true },
    { id: 'window-rate-cap', kind: 'WindowCap', param: '3 crossings / 60s', enabled: false },
  ];

  const receipts = [
    {
      id: '1',
      action: 'AgentPayout',
      amount: '9000000ugnot',
      recipient: 'g1unlisted',
      verdict: 'HALTED' as const,
      clause: 'single-outflow-cap',
      reason: 'amount 9000000ugnot exceeds the cap of 1000000ugnot',
      height: 43,
    },
  ];

  it('numbers the live clauses §01, §02', () => {
    const html = renderToStaticMarkup(
      <LivingStatuteLedger
        clauses={clauses}
        receipts={receipts}
        error=""
        codeExecutionDisabled={false}
        onRetry={() => {}}
        onDraftClause={() => {}}
      />,
    );
    expect(html).toContain('§01');
    expect(html).toContain('§02');
    expect(html).toContain('MaxSingleOutflow');
    expect(html).toContain('WindowCap');
    expect(html).toContain('Armed');
    expect(html).toContain('Dormant');
  });

  it('offers the draft action and an honest retry when the realm cannot be read', () => {
    const html = renderToStaticMarkup(
      <LivingStatuteLedger
        clauses={[]}
        receipts={[]}
        error="transport failure calling abci_query"
        codeExecutionDisabled={false}
        onRetry={() => {}}
        onDraftClause={() => {}}
      />,
    );
    expect(html).toContain('+ Draft new clause');
    expect(html).toContain('The statute could not be read: transport failure calling abci_query');
    expect(html).toContain('Retry');
  });

  it('names the reason when the node refuses realm code execution', () => {
    const html = renderToStaticMarkup(
      <LivingStatuteLedger
        clauses={[]}
        receipts={[]}
        error="rpc.allow_code_execution = false"
        codeExecutionDisabled
        onRetry={() => {}}
        onDraftClause={() => {}}
      />,
    );
    expect(html).toContain('rpc.allow_code_execution = false');
    expect(html).not.toContain('The statute could not be read: rpc.allow_code_execution = false');
  });
});

describe('Crossing trace rail', () => {
  it('renders one frame per step and stamps the verdict', () => {
    const html = renderToStaticMarkup(
      <CrossingTraceRail
        traces={[
          {
            id: 'receipt-1',
            source: 'realm',
            frames: [
              { id: 'crossing', label: 'Crossing', detail: 'AgentPayout' },
              { id: 'amount', label: 'Amount', detail: '9000000ugnot', mono: true },
            ],
            verdict: 'HALTED',
            verdictCode: 'MAX_SINGLE_OUTFLOW_EXCEEDED',
            reason: 'amount exceeds the cap',
            height: 43,
          },
        ]}
      />,
    );
    expect(html).toContain('Crossing trace');
    expect(html).toContain('Recorded on chain');
    expect(html).toContain('AgentPayout');
    expect(html).toContain('9000000ugnot');
    expect(html).toContain('MAX_SINGLE_OUTFLOW_EXCEEDED');
    expect(html).toContain('HALTED');
    expect(html).toContain('data-verdict="HALTED"');
  });

  it('states the empty reason rather than rendering a clean-looking rail', () => {
    const html = renderToStaticMarkup(<CrossingTraceRail traces={[]} />);
    expect(html).toContain('No crossing has been traced yet.');
    expect(html).not.toContain('data-verdict');
  });
});

describe('deterministic clause rendering', () => {
  it('renders the predicate of each clause kind from its parameter', () => {
    expect(predicateSource({ id: 'a', kind: 'MaxSingleOutflow', param: '1000000ugnot' })).toContain(
      'return amount <= 1000000',
    );
    expect(predicateSource({ id: 'b', kind: 'WindowCap', param: '3 crossings / 60s' })).toContain(
      'return crossingsInWindow < 3',
    );
    expect(predicateSource({ id: 'c', kind: 'CircuitBreaker', param: '' })).toContain('return !breakerTripped');
  });

  it('splits the realm parameters the way the realm signature expects', () => {
    expect(paramsFor('MaxSingleOutflow', '1000000ugnot')).toEqual(['1000000ugnot']);
    expect(paramsFor('WindowCap', '3 crossings / 60s')).toEqual(['3', '60']);
    expect(paramsFor('RecipientAllowlist', 'a, b')).toEqual(['a', 'b']);
    expect(paramsFor('CircuitBreaker', '')).toEqual([]);
  });

  it('states the rule of a clause in plain language', () => {
    expect(ruleText('MaxSingleOutflow', '1000000ugnot')).toBe(
      'No single crossing may move more than 1000000ugnot.',
    );
    expect(ruleText('CircuitBreaker', '')).toBe(
      'Every crossing is refused while the circuit breaker is tripped.',
    );
  });
});
