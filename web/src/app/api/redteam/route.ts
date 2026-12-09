import { NextResponse } from 'next/server';
import { z } from 'zod';
import { buildRedteamMessages, callGroq, parseGroqContent } from '@/lib/groq';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RedteamRequest = z.object({
  kind: z.string().min(3).max(80),
  param: z.string().max(400).optional().default(''),
});

/**
 * POST /api/redteam — generate adversarial crossing cases for a clause using
 * Groq, so an operator can see what the statute actually stops.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid JSON body', code: 'BAD_REQUEST' }, { status: 400 });
  }

  const parsed = RedteamRequest.safeParse(body);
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
        error: 'GROQ_API_KEY is not configured on the server, so the red-team cases cannot be generated.',
        code: 'GROQ_NOT_CONFIGURED',
      },
      { status: 503 },
    );
  }

  try {
    const completion = await callGroq(
      buildRedteamMessages(parsed.data.kind, parsed.data.param ?? ''),
      apiKey,
    );
    const content = parseGroqContent(completion.content);
    if (content === null) {
      return NextResponse.json(
        { error: 'the model did not return a JSON case list', code: 'BAD_MODEL_OUTPUT' },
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
