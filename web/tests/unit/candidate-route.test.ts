import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as candidatePost } from '@/app/api/candidate/route';

function request(body: unknown): Request {
  return new Request('http://localhost/api/candidate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function rpcResponse(data: string): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      result: {
        response: {
          ResponseBase: {
            Error: null,
            Data: Buffer.from(data, 'utf8').toString('base64'),
          },
        },
      },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

describe('POST /api/candidate', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('rejects an empty treasury balance instead of treating it as zero', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => rpcResponse('')));

    const response = await candidatePost(
      request({
        agentAddr: 'g1agent',
        allowlistedRecipient: 'g1allowed',
        unlistedRecipient: 'g1unlisted',
      }),
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: 'MISSING_BALANCE' });
  });
});
