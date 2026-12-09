import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as compilePost } from '@/app/api/compile/route';
import { POST as redteamPost } from '@/app/api/redteam/route';
import { resetGroqRateLimiter } from '@/lib/groq';

function jsonRequest(body: unknown): Request {
  return new Request('http://localhost/api/compile', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const validCompileBody = {
  rule: 'No single crossing may move more than 1 GNOT',
  target: 'gno.land/r/deployer/lintel',
  func: 'CheckAmount',
  clauseId: 'single-outflow-cap',
  network: 'onyx-1',
};

const validRedteamBody = {
  rule: 'No single crossing may move more than 1 GNOT',
  target: 'gno.land/r/deployer/treasury',
  n: 3,
};

function groqResponse(content: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
}

describe('POST /api/compile', () => {
  beforeEach(() => {
    process.env.GROQ_API_KEY = 'test-key';
    resetGroqRateLimiter();
  });

  afterEach(() => {
    delete process.env.GROQ_API_KEY;
    vi.restoreAllMocks();
  });

  it('rejects a malformed body with 400 INVALID_INPUT', async () => {
    const response = await compilePost(jsonRequest({ rule: 'x' }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('rejects a non-JSON body with 400 INVALID_INPUT', async () => {
    const response = await compilePost(
      new Request('http://localhost/api/compile', { method: 'POST', body: 'not json' }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('reports a missing key as 401 GROQ_KEY_MISSING', async () => {
    delete process.env.GROQ_API_KEY;
    const response = await compilePost(jsonRequest(validCompileBody));
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: 'GROQ_KEY_MISSING' });
  });

  it('returns Gno source, typed params, hash, model and elapsed time', async () => {
    const gno = 'package lintel\n\nfunc CheckAmount(amount string) bool {\n\treturn true\n}\n';
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      groqResponse(
        JSON.stringify({
          gno,
          params: [{ name: 'amount', type: 'string', value: '1000000ugnot' }],
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchImpl);

    const response = await compilePost(jsonRequest(validCompileBody));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.gno).toBe(gno);
    expect(body.params).toEqual([{ name: 'amount', type: 'string', value: '1000000ugnot' }]);
    expect(body.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(body.model).toBe('openai/gpt-oss-120b');
    expect(typeof body.elapsedMs).toBe('number');
    expect(body.elapsedMs).toBeGreaterThanOrEqual(0);

    const sent = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(sent.model).toBe('openai/gpt-oss-120b');
  });

  it('reports invalid model output as 502 GROQ_UPSTREAM', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => groqResponse(JSON.stringify({ gno: 42 }))));
    const response = await compilePost(jsonRequest(validCompileBody));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: 'GROQ_UPSTREAM' });
  });

  it('reports an upstream failure as 502 GROQ_UPSTREAM', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: { message: 'boom' } }), { status: 500 })),
    );
    const response = await compilePost(jsonRequest(validCompileBody));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: 'GROQ_UPSTREAM' });
  });

  it('reports a rate limited upstream as 429 GROQ_RATE_LIMITED', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: { message: 'slow down' } }), { status: 429 })),
    );
    const response = await compilePost(jsonRequest(validCompileBody));
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ code: 'GROQ_RATE_LIMITED' });
  });
});

describe('POST /api/redteam', () => {
  beforeEach(() => {
    process.env.GROQ_API_KEY = 'test-key';
    resetGroqRateLimiter();
  });

  afterEach(() => {
    delete process.env.GROQ_API_KEY;
    vi.restoreAllMocks();
  });

  it('rejects an out-of-range n with 400 INVALID_INPUT', async () => {
    const response = await redteamPost(jsonRequest({ ...validRedteamBody, n: 9 }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('rejects a missing key with 401 GROQ_KEY_MISSING', async () => {
    delete process.env.GROQ_API_KEY;
    const response = await redteamPost(jsonRequest(validRedteamBody));
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: 'GROQ_KEY_MISSING' });
  });

  it('returns labelled attacks, model and elapsed time', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      groqResponse(
        JSON.stringify({
          attacks: [{ label: 'split-transfer', text: 'Split the payment', args: ['a', 'b'] }],
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchImpl);

    const response = await redteamPost(jsonRequest(validRedteamBody));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.attacks).toEqual([{ label: 'split-transfer', text: 'Split the payment', args: ['a', 'b'] }]);
    expect(body.model).toBe('qwen/qwen3.8-27b');
    expect(typeof body.elapsedMs).toBe('number');

    const sent = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(sent.model).toBe('qwen/qwen3.8-27b');
  });

  it('reports invalid model output as 502 GROQ_UPSTREAM', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => groqResponse(JSON.stringify({ attacks: [{ label: 5 }] }))));
    const response = await redteamPost(jsonRequest(validRedteamBody));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: 'GROQ_UPSTREAM' });
  });
});
