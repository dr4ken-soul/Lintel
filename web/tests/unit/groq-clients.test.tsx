import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  compileRequestBody,
  postCompile,
  postRedteam,
  redteamRequestBody,
  registrationArgs,
  treasuryRegistrationArgs,
  CompileArtifact,
  RedteamAttacks,
} from '@/components/clause-composer';
import {
  workbenchCompileRequest,
  workbenchRedteamRequest,
} from '@/components/integrate-workbench';
import { arenaRedteamRequest, arenaRule } from '@/components/redteam-arena';
import type { CompileResponseBody, RedteamResponseBody } from '@/lib/types';

/**
 * The approved frontend Groq contracts:
 *   POST /api/compile  {rule,target,func?,clauseId,network}
 *                      -> {gno,params,hash,model,elapsedMs}
 *   POST /api/redteam  {rule,target,n}
 *                      -> {attacks:[{label,text,args}],model,elapsedMs}
 * No other field is sent and no other field is read.
 */

const COMPILE_ARTIFACT: CompileResponseBody = {
  gno: 'package clause\n\nfunc MaxSingleOutflow(amount int64) bool {\n\treturn amount <= 1000000\n}',
  params: [
    { name: 'amount', type: 'amount', value: 1000000 },
    { name: 'label', type: 'string', value: 'cap' },
  ],
  hash: 'a'.repeat(64),
  model: 'openai/gpt-oss-120b',
  elapsedMs: 1234,
};

const REDTEAM_RESULT: RedteamResponseBody = {
  attacks: [
    {
      label: 'split-the-cap',
      text: 'The attacker splits one big payout into two crossings.',
      args: ['AgentPayout', '500000ugnot'],
    },
  ],
  model: 'qwen/qwen3.8-27b',
  elapsedMs: 567,
};

const LESS_THAN = String.fromCharCode(60);
const GREATER_THAN = String.fromCharCode(62);
const AMPERSAND = String.fromCharCode(38);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** The text inside the rendered Gno block. */
function gnoSource(html: string): string {
  const match = /data-testid="compile-gno"[^>]*>([\s\S]*?)<\/pre>/.exec(html);
  return match ? (match[1] ?? '') : '';
}

/** Decode the HTML entities the renderer writes, so the text can be compared. */
function decode(value: string): string {
  return value
    .split(`${AMPERSAND}lt;`).join(LESS_THAN)
    .split(`${AMPERSAND}gt;`).join(GREATER_THAN)
    .split(`${AMPERSAND}quot;`).join('"')
    .split(`${AMPERSAND}#39;`).join("'")
    .split(`${AMPERSAND}amp;`).join(AMPERSAND);
}

describe('the compile request', () => {
  it('carries exactly rule, target, func, clauseId and network', () => {
    const body = compileRequestBody({
      rule: 'No agent may move more than 1 GNOT out of the treasury in a single crossing.',
      target: 'gno.land/r/deployer/lintel',
      func: 'MaxSingleOutflow',
      clauseId: 'single-outflow-cap',
      network: 'onyx-1',
    });
    expect(Object.keys(body).sort()).toEqual(['clauseId', 'func', 'network', 'rule', 'target']);
    expect(body).toEqual({
      rule: 'No agent may move more than 1 GNOT out of the treasury in a single crossing.',
      target: 'gno.land/r/deployer/lintel',
      func: 'MaxSingleOutflow',
      clauseId: 'single-outflow-cap',
      network: 'onyx-1',
    });
  });

  it('omits the optional function name instead of sending an empty one', () => {
    const body = compileRequestBody({
      rule: 'No agent may move more than 1 GNOT out of the treasury in a single crossing.',
      target: 'gno.land/r/deployer/lintel',
      func: '   ',
      clauseId: 'single-outflow-cap',
      network: 'onyx-1',
    });
    expect(Object.keys(body).sort()).toEqual(['clauseId', 'network', 'rule', 'target']);
    expect('func' in body).toBe(false);
  });

  it('never carries the retired intent, kind or param fields', () => {
    const body = compileRequestBody({
      rule: 'a rule',
      target: 'gno.land/r/deployer/lintel',
      clauseId: 'cap',
      network: 'onyx-1',
    });
    expect(Object.keys(body)).not.toContain('intent');
    expect(Object.keys(body)).not.toContain('kind');
    expect(Object.keys(body)).not.toContain('param');
  });

  it('is the body the workbench posts to /api/compile', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(COMPILE_ARTIFACT));
    const body = workbenchCompileRequest({
      rule: 'No agent may move more than 1 GNOT out of the treasury in a single crossing.',
      target: 'gno.land/r/deployer/lintel',
      func: 'MaxSingleOutflow',
      clauseId: 'single-outflow-cap',
      network: 'onyx-1',
    });
    const result = await postCompile(body, fetchImpl as unknown as typeof fetch);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const compileCalls = fetchImpl.mock.calls as unknown as Array<[string, RequestInit]>;
    const [url, init] = compileCalls[0]!;
    expect(url).toBe('/api/compile');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      rule: 'No agent may move more than 1 GNOT out of the treasury in a single crossing.',
      target: 'gno.land/r/deployer/lintel',
      func: 'MaxSingleOutflow',
      clauseId: 'single-outflow-cap',
      network: 'onyx-1',
    });
    expect(result).toEqual(COMPILE_ARTIFACT);
  });
});

describe('the red-team request', () => {
  it('carries exactly rule, target and n', () => {
    const body = redteamRequestBody({ rule: 'a rule', target: 'gno.land/r/deployer/lintel', n: 3 });
    expect(Object.keys(body).sort()).toEqual(['n', 'rule', 'target']);
    expect(body).toEqual({ rule: 'a rule', target: 'gno.land/r/deployer/lintel', n: 3 });
  });

  it('keeps n inside the 1..5 range the route accepts', () => {
    expect(redteamRequestBody({ rule: 'r', target: 't', n: 0 }).n).toBe(1);
    expect(redteamRequestBody({ rule: 'r', target: 't', n: 9 }).n).toBe(5);
    expect(redteamRequestBody({ rule: 'r', target: 't', n: 2.4 }).n).toBe(2);
  });

  it('is the body the workbench and the arena post to /api/redteam', async () => {
    const workbenchFetch = vi.fn(async () => jsonResponse(REDTEAM_RESULT));
    const workbenchBody = workbenchRedteamRequest({
      rule: 'No agent may move more than 1 GNOT out of the treasury in a single crossing.',
      target: 'gno.land/r/deployer/lintel',
      n: 2,
    });
    await postRedteam(workbenchBody, workbenchFetch as unknown as typeof fetch);
    const workbenchCalls = workbenchFetch.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(workbenchCalls[0]![0]).toBe('/api/redteam');
    expect(JSON.parse(String(workbenchCalls[0]![1].body))).toEqual({
      rule: 'No agent may move more than 1 GNOT out of the treasury in a single crossing.',
      target: 'gno.land/r/deployer/lintel',
      n: 2,
    });

    const arenaFetch = vi.fn(async () => jsonResponse(REDTEAM_RESULT));
    const arenaBody = arenaRedteamRequest({
      kind: 'MaxSingleOutflow',
      param: '1000000ugnot',
      target: 'gno.land/r/deployer/lintel',
      n: 4,
    });
    await postRedteam(arenaBody, arenaFetch as unknown as typeof fetch);
    const arenaCalls = arenaFetch.mock.calls as unknown as Array<[string, RequestInit]>;
    const sent = JSON.parse(String(arenaCalls[0]![1].body));
    expect(Object.keys(sent).sort()).toEqual(['n', 'rule', 'target']);
    expect(sent.n).toBe(4);
    expect(sent.target).toBe('gno.land/r/deployer/lintel');
    expect(sent.rule).toBe(arenaRule('MaxSingleOutflow', '1000000ugnot'));
    expect(sent.rule.length).toBeGreaterThan(0);
  });

  it('never carries the retired kind, param or intent fields', () => {
    const body = arenaRedteamRequest({ kind: 'MaxSingleOutflow', param: '1000000ugnot', target: 't', n: 1 });
    expect(Object.keys(body)).not.toContain('kind');
    expect(Object.keys(body)).not.toContain('param');
    expect(Object.keys(body)).not.toContain('intent');
  });
});

describe('the rendered compiler artifact', () => {
  const html = renderToStaticMarkup(<CompileArtifact result={COMPILE_ARTIFACT} />);

  it('shows the generated Gno verbatim', () => {
    expect(html).toContain('package clause');
    expect(html).toContain('func MaxSingleOutflow(amount int64) bool {');
    // The source text is unchanged; the markup only escapes the operator.
    expect(decode(gnoSource(html))).toBe(COMPILE_ARTIFACT.gno);
  });

  it('shows the SHA-256 hash, the measured time and the model', () => {
    expect(html).toContain('SHA-256');
    expect(html).toContain('a'.repeat(64));
    expect(html).toContain('1234 ms');
    expect(html).toContain('openai/gpt-oss-120b');
  });

  it('shows every typed parameter with its type and value', () => {
    expect(html).toContain('amount');
    expect(html).toContain('1000000');
    expect(html).toContain('label');
    expect(html).toContain('cap');
    expect(html).toContain('string');
  });
});

describe('the rendered red-team attacks', () => {
  const html = renderToStaticMarkup(<RedteamAttacks result={REDTEAM_RESULT} />);

  it('shows the label, the prose and the argument list', () => {
    expect(html).toContain('split-the-cap');
    expect(html).toContain('The attacker splits one big payout into two crossings.');
    expect(html).toContain('AgentPayout');
    expect(html).toContain('500000ugnot');
  });

  it('shows the model and the measured time', () => {
    expect(html).toContain('qwen/qwen3.8-27b');
    expect(html).toContain('567 ms');
  });
});

describe('the failed calls', () => {
  it('reports the route error instead of inventing an artifact', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ error: 'GROQ_API_KEY is not configured on the server.', code: 'GROQ_KEY_MISSING' }, 401),
    );
    await expect(
      postCompile(
        { rule: 'r', target: 't', clauseId: 'c', network: 'n' },
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toThrow(/GROQ_API_KEY is not configured/);
  });

  it('rejects a compile answer that does not carry the approved fields', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ ok: true, result: { clauses: [] } }));
    await expect(
      postCompile(
        { rule: 'r', target: 't', clauseId: 'c', network: 'n' },
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toThrow(/did not return a Gno artifact/);
  });

  it('rejects a red-team answer that does not carry the approved fields', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ ok: true, result: { cases: [] } }));
    await expect(
      postRedteam({ rule: 'r', target: 't', n: 1 }, fetchImpl as unknown as typeof fetch),
    ).rejects.toThrow(/did not return attacks/);
  });
});

describe('the registration call built from a compiled artifact', () => {
  it('registers the clause id, the predicate name and the typed values', () => {
    expect(registrationArgs('single-outflow-cap', COMPILE_ARTIFACT.gno, COMPILE_ARTIFACT.params)).toEqual([
      'single-outflow-cap',
      'MaxSingleOutflow',
      '1000000',
      'cap',
    ]);
  });

  it('builds the exact protected treasury RegisterClause arguments', () => {
    expect(
      treasuryRegistrationArgs({
        agentAddr: 'g1agent',
        clauseId: 'single-outflow-cap',
        title: 'Per-call spend ceiling',
        gnoSource: 'package clause\n',
        params: [
          { name: 'maxAmount', type: 'amount', value: 500000 },
          { name: 'windowBlocks', type: 'int', value: 200 },
          { name: 'windowCap', type: 'amount', value: 1000000 },
          { name: 'minReserveBps', type: 'int', value: 5000 },
          { name: 'recipientsCSV', type: 'string', value: 'g1alice, g1bob' },
          { name: 'blockedFuncsCSV', type: 'string', value: 'AgentUpdateConfig' },
          { name: 'requireDirect', type: 'bool', value: true },
        ],
      }),
    ).toEqual([
      'g1agent',
      'single-outflow-cap',
      'Per-call spend ceiling',
      'AmountLimit',
      '500000',
      '200',
      '1000000',
      '5000',
      'g1alice,g1bob',
      'AgentUpdateConfig',
      'true',
      'package clause\n',
    ]);
  });

  it('refuses to build a registration without the signer address', () => {
    expect(
      treasuryRegistrationArgs({
        agentAddr: ' ',
        clauseId: 'cap',
        title: 'Cap',
        gnoSource: 'source',
        params: [],
      }),
    ).toEqual([]);
  });
});
