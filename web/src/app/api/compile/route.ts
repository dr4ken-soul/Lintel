import { NextResponse } from 'next/server';
import { z } from 'zod';
import { buildCompileMessages, callGroq, parseGroqContent } from '@/lib/groq';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CompileRequest = z.object({
  intent: z.string().min(8, 'describe the rule in at least eight characters').max(4000),
});

/**
 * POST /api/compile — turn a plain-language rule into a clause specification
 * using Groq. The API key is read from the server environment only.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid JSON body', code: 'BAD_REQUEST' }, { status: 400 });
  }

  const parsed = CompileRequest.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((issue) => issue.message).join('; '), code: 'BAD_REQUEST' },
      { status: 400 },
    );
  }

  const apiKey = process.env.GROQ_API_KEY ?? '';
  if (!apiKey) {
    return NextResponse.json(
      {
        error: 'GROQ_API_KEY is not configured on the server, so the rule cannot be compiled by the model.',
        code: 'GROQ_NOT_CONFIGURED',
      },
      { status: 503 },
    );
  }

  try {
    const completion = await callGroq(buildCompileMessages(parsed.data.intent), apiKey);
    const content = parseGroqContent(completion.content);
    if (content === null) {
      return NextResponse.json(
        { error: 'the model did not return a JSON clause specification', code: 'BAD_MODEL_OUTPUT' },
        { status: 502 },
      );
    }
    return NextResponse.json({ ok: true, result: content });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message, code: 'GROQ_REQUEST_FAILED' },
      { status: 502 },
    );
  }
}
