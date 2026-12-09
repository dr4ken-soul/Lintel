/**
 * Groq helpers for the compile and red-team routes.
 *
 * The API key stays server-side. These helpers only build requests and parse
 * responses so they can be unit tested without network access.
 */

export const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
export const GROQ_MODEL = 'llama-3.3-70b-versatile';

export interface GroqMessage {
  role: 'system' | 'user';
  content: string;
}

const CLAUSE_KINDS = [
  'MaxSingleOutflow',
  'RecipientAllowlist',
  'WindowCap',
  'CircuitBreaker',
  'ReserveFloor',
  'RealmHopAllowlist',
  'FunctionBlocklist',
];

const HALT_CODES = [
  'MAX_SINGLE_OUTFLOW_EXCEEDED',
  'UNLISTED_RECIPIENT',
  'UNAUTHORIZED_REALM_HOP',
  'WINDOW_CAP_EXCEEDED',
  'RESERVE_FLOOR_BREACH',
  'BLOCKED_FUNCTION',
  'CIRCUIT_BREAKER_TRIPPED',
];

export function buildCompileMessages(intent: string): GroqMessage[] {
  const system = [
    'You compile a plain-language rule into a Lintel statute clause specification.',
    'Reply with JSON only, shaped as {"clauses":[{"id":"kebab-case-id","kind":"<kind>","param":"string","enabled":true,"reason":"one sentence"}]}.',
    `Allowed kinds: ${CLAUSE_KINDS.join(', ')}.`,
    `Each clause may halt with one of: ${HALT_CODES.join(', ')}.`,
    'Never invent a kind outside the allowed list. Keep at most four clauses.',
  ].join(' ');

  return [
    { role: 'system', content: system },
    { role: 'user', content: intent },
  ];
}

export function buildRedteamMessages(kind: string, param: string): GroqMessage[] {
  const system = [
    'You red-team a Lintel statute clause.',
    'Reply with JSON only, shaped as {"cases":[{"id":"kebab-case-id","title":"short title","attempt":"what an agent would try","expected":"ALLOWED or HALTED","expectedCode":"<halt code or empty>","why":"one sentence"}]}.',
    `The clause kind is ${kind} with param ${param || '(none)'}.`,
    `Halt codes: ${HALT_CODES.join(', ')}.`,
    'Produce exactly four cases: two that must pass and two that must halt.',
  ].join(' ');

  return [
    { role: 'system', content: system },
    { role: 'user', content: `Red-team clause ${kind} (${param || 'no param'}).` },
  ];
}

/** Pull the first JSON object out of a model answer, fenced or embedded in prose. */
export function parseGroqContent(content: string): unknown | null {
  if (!content) return null;
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] ?? content;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

export interface GroqCompletion {
  content: string;
  raw: unknown;
}

/** Call Groq chat completions. Requires a server-side API key. */
export async function callGroq(
  messages: GroqMessage[],
  apiKey: string,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<GroqCompletion> {
  if (!apiKey) throw new Error('GROQ_API_KEY is not configured');

  const response = await fetchImpl(GROQ_ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages,
      temperature: 0.2,
      response_format: { type: 'json_object' },
    }),
  });

  const text = await response.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Groq returned a non-JSON response (HTTP ${response.status})`);
  }

  if (!response.ok) {
    const message =
      typeof json === 'object' && json !== null && 'error' in json
        ? String((json as { error: { message?: string } }).error?.message ?? 'Groq request failed')
        : `Groq request failed (HTTP ${response.status})`;
    throw new Error(message);
  }

  const choices = (json as { choices?: { message?: { content?: string } }[] }).choices ?? [];
  const content = choices[0]?.message?.content ?? '';
  return { content, raw: json };
}
