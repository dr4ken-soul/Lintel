import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  GroqError,
  REDTEAM_MODEL,
  RedteamOutputSchema,
  buildRedteamMessages,
  callGroq,
  getGroqRateLimiter,
  parseGroqContent,
} from '@/lib/groq';
import type { ApiErrorBody, RedteamResponseBody } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RedteamRequest = z.object({
  rule: z.string().min(1).max(4000),
  target: z.string().min(1).max(400),
  n: z.number().int().min(1).max(5),
});

function errorResponse(error: string, code: ApiErrorBody['code'], status: number): NextResponse {
  return NextResponse.json({ error, code } satisfies ApiErrorBody, { status });
}

/**
 * POST /api/redteam. Generates adversarial crossing cases for a rule using
 * the pinned red-team model, so an operator can see what the statute actually
 * stops. The API key is read from the server environment only.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse('invalid JSON body', 'INVALID_INPUT', 400);
  }

  const parsed = RedteamRequest.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      parsed.error.issues.map((issue) => issue.message).join('; '),
      'INVALID_INPUT',
      400,
    );
  }

  const apiKey = process.env.GROQ_API_KEY ?? '';
  if (!apiKey) {
    return errorResponse(
      'GROQ_API_KEY is not configured on the server, so the red-team cases cannot be generated.',
      'GROQ_KEY_MISSING',
      401,
    );
  }

  const startedAt = Date.now();
  try {
    const completion = await getGroqRateLimiter().run(() =>
      callGroq({
        messages: buildRedteamMessages(parsed.data),
        apiKey,
        model: REDTEAM_MODEL,
      }),
    );
    const content = parseGroqContent(completion.content);
    const output = RedteamOutputSchema.safeParse(content);
    if (!output.success) {
      return errorResponse('the model did not return a valid attack list', 'GROQ_UPSTREAM', 502);
    }
    const payload: RedteamResponseBody = {
      attacks: output.data.attacks,
      model: REDTEAM_MODEL,
      elapsedMs: Date.now() - startedAt,
    };
    return NextResponse.json(payload);
  } catch (error) {
    if (error instanceof GroqError) {
      return errorResponse(error.message, error.code, error.status);
    }
    return errorResponse(
      (error as Error).message || 'the red-team request failed',
      'GROQ_UPSTREAM',
      502,
    );
  }
}
