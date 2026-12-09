import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  COMPILER_MODEL,
  CompileOutputSchema,
  GroqError,
  buildCompileMessages,
  callGroq,
  getGroqRateLimiter,
  hashSource,
  parseGroqContent,
} from '@/lib/groq';
import type { ApiErrorBody, CompileResponseBody } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CompileRequest = z.object({
  rule: z.string().min(1).max(4000),
  target: z.string().min(1).max(400),
  func: z.string().min(1).max(200).optional(),
  clauseId: z.string().min(1).max(200),
  network: z.string().min(1).max(200),
});

function errorResponse(error: string, code: ApiErrorBody['code'], status: number): NextResponse {
  return NextResponse.json({ error, code } satisfies ApiErrorBody, { status });
}

/**
 * POST /api/compile. Turns a plain-language rule into inspectable Gno source
 * plus typed params using the pinned compiler model. The API key is read from
 * the server environment only.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse('invalid JSON body', 'INVALID_INPUT', 400);
  }

  const parsed = CompileRequest.safeParse(body);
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
      'GROQ_API_KEY is not configured on the server, so the rule cannot be compiled by the model.',
      'GROQ_KEY_MISSING',
      401,
    );
  }

  const startedAt = Date.now();
  try {
    const completion = await getGroqRateLimiter().run(() =>
      callGroq({
        messages: buildCompileMessages(parsed.data),
        apiKey,
        model: COMPILER_MODEL,
      }),
    );
    const content = parseGroqContent(completion.content);
    const output = CompileOutputSchema.safeParse(content);
    if (!output.success) {
      return errorResponse(
        'the model did not return valid Gno source with typed params',
        'GROQ_UPSTREAM',
        502,
      );
    }
    const payload: CompileResponseBody = {
      gno: output.data.gno,
      params: output.data.params,
      hash: hashSource(output.data.gno),
      model: COMPILER_MODEL,
      elapsedMs: Date.now() - startedAt,
    };
    return NextResponse.json(payload);
  } catch (error) {
    if (error instanceof GroqError) {
      return errorResponse(error.message, error.code, error.status);
    }
    return errorResponse(
      (error as Error).message || 'the compiler request failed',
      'GROQ_UPSTREAM',
      502,
    );
  }
}
