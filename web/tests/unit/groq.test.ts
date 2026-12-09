import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  COMPILER_MODEL,
  REDTEAM_MODEL,
  GROQ_RPM_LIMIT,
  GroqError,
  buildCompileMessages,
  buildRedteamMessages,
  callGroq,
  createGroqRateLimiter,
  hashSource,
  parseGroqContent,
  resetGroqRateLimiter,
} from '@/lib/groq';

describe('model pins', () => {
  it('uses exactly the approved compiler and red-team models', () => {
    expect(COMPILER_MODEL).toBe('openai/gpt-oss-120b');
    expect(REDTEAM_MODEL).toBe('qwen/qwen3.8-27b');
  });
});

describe('buildCompileMessages', () => {
  it('asks for deterministic Gno source plus typed params, not clauses', () => {
    const messages = buildCompileMessages({
      rule: 'No single crossing may move more than 1 GNOT',
      target: 'gno.land/r/deployer/lintel',
      func: 'CheckAmount',
      clauseId: 'single-outflow-cap',
      network: 'onyx-1',
    });
    const system = messages[0]?.content ?? '';
    expect(system).toContain('Gno');
    expect(system).toContain('params');
    expect(system).not.toContain('"clauses"');
    const user = messages[1]?.content ?? '';
    expect(user).toContain('No single crossing may move more than 1 GNOT');
    expect(user).toContain('gno.land/r/deployer/lintel');
    expect(user).toContain('CheckAmount');
    expect(user).toContain('single-outflow-cap');
    expect(user).toContain('onyx-1');
  });

  it('omits the function name when none was given', () => {
    const messages = buildCompileMessages({
      rule: 'Block unlisted recipients',
      target: 'gno.land/r/deployer/lintel',
      clauseId: 'recipient-allowlist',
      network: 'onyx-1',
    });
    expect(messages[1]?.content).not.toContain('func:');
  });
});

describe('buildRedteamMessages', () => {
  it('asks for exactly n labelled attacks against the rule', () => {
    const messages = buildRedteamMessages({
      rule: 'No single crossing may move more than 1 GNOT',
      target: 'gno.land/r/deployer/treasury',
      n: 3,
    });
    const system = messages[0]?.content ?? '';
    expect(system).toContain('label');
    expect(system).toContain('args');
    expect(messages[1]?.content).toContain('3');
    expect(messages[1]?.content).toContain('gno.land/r/deployer/treasury');
  });
});

describe('parseGroqContent', () => {
  it('extracts a JSON object from a fenced code block', () => {
    expect(parseGroqContent('```json\n{"gno":"package lintel"}\n```')).toEqual({ gno: 'package lintel' });
  });

  it('extracts a JSON object embedded in prose', () => {
    expect(parseGroqContent('Here you go: {"gno":"package lintel"} done')).toEqual({ gno: 'package lintel' });
  });

  it('returns null when there is no JSON object', () => {
    expect(parseGroqContent('no json here')).toBeNull();
  });
});

describe('hashSource', () => {
  it('is a stable sha256 hex digest of the source', () => {
    expect(hashSource('package lintel')).toMatch(/^[0-9a-f]{64}$/);
    expect(hashSource('package lintel')).toBe(hashSource('package lintel'));
    expect(hashSource('package lintel')).not.toBe(hashSource('package lintel '));
  });
});

describe('callGroq', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('posts the pinned model with a json_schema response format', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({ choices: [{ message: { content: '{"gno":"package lintel"}' } }] }), { status: 200 }),
    );
    const completion = await callGroq({
      messages: [{ role: 'user', content: 'hi' }],
      apiKey: 'secret-key',
      model: COMPILER_MODEL,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(completion.content).toBe('{"gno":"package lintel"}');
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.model).toBe('openai/gpt-oss-120b');
    expect(body.response_format.type).toBe('json_schema');
    expect(body.response_format.json_schema.schema).toBeTruthy();
    const headers = fetchImpl.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer secret-key');
  });

  it('falls back to json_object when the upstream rejects json_schema', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'response_format json_schema is not supported' } }), {
          status: 400,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: '{"attacks":[]}' } }] }), { status: 200 }),
      );
    const completion = await callGroq({
      messages: [{ role: 'user', content: 'hi' }],
      apiKey: 'secret-key',
      model: REDTEAM_MODEL,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(completion.content).toBe('{"attacks":[]}');
    const retry = JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body));
    expect(retry.response_format).toEqual({ type: 'json_object' });
  });

  it('maps an upstream 429 to GROQ_RATE_LIMITED', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ error: { message: 'Rate limit reached' } }), { status: 429 }),
    );
    await expect(
      callGroq({
        messages: [{ role: 'user', content: 'hi' }],
        apiKey: 'secret-key',
        model: COMPILER_MODEL,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'GROQ_RATE_LIMITED', status: 429 });
  });

  it('maps an upstream failure to GROQ_UPSTREAM', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ error: { message: 'boom' } }), { status: 500 }),
    );
    await expect(
      callGroq({
        messages: [{ role: 'user', content: 'hi' }],
        apiKey: 'secret-key',
        model: COMPILER_MODEL,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'GROQ_UPSTREAM', status: 502 });
  });

  it('maps an aborted request to GROQ_TIMEOUT', async () => {
    const fetchImpl = vi.fn((_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      }),
    );
    await expect(
      callGroq({
        messages: [{ role: 'user', content: 'hi' }],
        apiKey: 'secret-key',
        model: COMPILER_MODEL,
        timeoutMs: 5,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'GROQ_TIMEOUT', status: 504 });
  });

  it('refuses to run without a key', async () => {
    await expect(
      callGroq({ messages: [{ role: 'user', content: 'hi' }], apiKey: '', model: COMPILER_MODEL }),
    ).rejects.toMatchObject({ code: 'GROQ_KEY_MISSING', status: 401 });
  });
});

describe('rate limiter', () => {
  beforeEach(() => {
    resetGroqRateLimiter();
  });

  it('rejects with GROQ_RATE_LIMITED beyond 30 requests per minute', async () => {
    let now = 1_000_000;
    const limiter = createGroqRateLimiter({
      limit: GROQ_RPM_LIMIT,
      windowMs: 60_000,
      now: () => now,
    });
    for (let index = 0; index < GROQ_RPM_LIMIT; index += 1) {
      await expect(limiter.run(async () => index)).resolves.toBe(index);
    }
    await expect(limiter.run(async () => 999)).rejects.toMatchObject({
      code: 'GROQ_RATE_LIMITED',
      status: 429,
    });
    now += 60_001;
    await expect(limiter.run(async () => 1000)).resolves.toBe(1000);
  });

  it('serializes the queue so only one request runs at a time', async () => {
    const limiter = createGroqRateLimiter({ limit: 30, windowMs: 60_000 });
    let active = 0;
    let maxActive = 0;
    const tasks = Array.from({ length: 5 }, () =>
      limiter.run(async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 2));
        active -= 1;
        return true;
      }),
    );
    await Promise.all(tasks);
    expect(maxActive).toBe(1);
  });

  it('throws a GroqError instance carrying the honest code', () => {
    const error = new GroqError('GROQ_UPSTREAM', 'boom', 502);
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe('GROQ_UPSTREAM');
    expect(error.status).toBe(502);
  });
});
