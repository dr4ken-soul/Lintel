/**
 * Groq helpers for the compile and red-team routes.
 *
 * The API key stays server-side. These helpers only build requests and parse
 * responses so they can be unit tested without network access.
 */

import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { CompileParam, CompileRequestBody, RedteamRequestBody } from '@/lib/types';

export const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

/** The approved compiler model. Pinned exactly. */
export const COMPILER_MODEL = 'openai/gpt-oss-120b';
/** The approved red-team model. Pinned exactly. */
export const REDTEAM_MODEL = 'qwen/qwen3.8-27b';

/** Requests per minute allowed through the server queue. */
export const GROQ_RPM_LIMIT = 30;
/** Window used for the requests-per-minute budget. */
export const GROQ_RATE_WINDOW_MS = 60_000;
/** Default upstream request timeout. */
export const GROQ_TIMEOUT_MS = 30_000;

export interface GroqMessage {
  role: 'system' | 'user';
  content: string;
}

/** Honest, stable error classes shared by both routes. */
export type GroqErrorCode =
  | 'INVALID_INPUT'
  | 'GROQ_KEY_MISSING'
  | 'GROQ_RATE_LIMITED'
  | 'GROQ_UPSTREAM'
  | 'GROQ_TIMEOUT';

export class GroqError extends Error {
  readonly code: GroqErrorCode;
  readonly status: number;

  constructor(code: GroqErrorCode, message: string, status: number) {
    super(message);
    this.name = 'GroqError';
    this.code = code;
    this.status = status;
  }
}

const COMPILE_PARAM_TYPES = [
  'string',
  'int',
  'bool',
  'address',
  'duration',
  'amount',
] as const;

/** zod schema for the typed parameters the compiler emits. */
export const CompileParamSchema = z.object({
  name: z.string().min(1),
  type: z.enum(COMPILE_PARAM_TYPES),
  value: z.union([z.string(), z.number(), z.boolean()]),
});

/** zod schema for the compiler's model output. */
export const CompileOutputSchema = z.object({
  gno: z.string().min(1),
  params: z.array(CompileParamSchema),
});

/** zod schema for the red-team model's output. */
export const RedteamOutputSchema = z.object({
  attacks: z.array(
    z.object({
      label: z.string().min(1),
      text: z.string().min(1),
      args: z.array(z.string()),
    }),
  ),
});

/** JSON schema used with Groq's `response_format: json_schema`. */
const COMPILE_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['gno', 'params'],
  properties: {
    gno: {
      type: 'string',
      description: 'Complete, deterministic Gno source for the compiled clause.',
    },
    params: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'type', 'value'],
        properties: {
          name: { type: 'string' },
          type: { type: 'string', enum: [...COMPILE_PARAM_TYPES] },
          value: { type: ['string', 'number', 'boolean'] },
        },
      },
    },
  },
} as const;

const REDTEAM_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['attacks'],
  properties: {
    attacks: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['label', 'text', 'args'],
        properties: {
          label: { type: 'string' },
          text: { type: 'string' },
          args: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
} as const;

/** JSON schema for a given model, used when the upstream supports json_schema. */
export function jsonSchemaFor(model: string): unknown {
  if (model === COMPILER_MODEL) return COMPILE_JSON_SCHEMA;
  if (model === REDTEAM_MODEL) return REDTEAM_JSON_SCHEMA;
  return COMPILE_JSON_SCHEMA;
}

/**
 * Build the compiler prompt. The model must emit one deterministic Gno source
 * plus its typed parameters, not a list of clauses.
 */
export function buildCompileMessages(input: CompileRequestBody): GroqMessage[] {
  const system = [
    'You compile a plain-language rule into a single deterministic Gno function that a policy realm can run.',
    'Reply with JSON only, shaped as {"gno":"<complete Gno source>","params":[{"name":"...","type":"string|int|bool|address|duration|amount","value":...}]}.',
    'The gno field must contain the whole compilable Gno source: package clause, imports, and the function body.',
    'The params field must list every typed parameter the generated function depends on.',
    'Never emit prose, markdown fences, alternative versions, or a clause list. Emit exactly one Gno source and its typed params.',
    'Keep the generated source deterministic: no timestamps, no randomness, no placeholder comments.',
  ].join(' ');

  const user = [
    `rule: ${input.rule}`,
    `target: ${input.target}`,
    input.func ? `func: ${input.func}` : null,
    `clauseId: ${input.clauseId}`,
    `network: ${input.network}`,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** Build the red-team prompt for exactly `n` attacks. */
export function buildRedteamMessages(input: RedteamRequestBody): GroqMessage[] {
  const system = [
    'You red-team a plain-language rule by proposing concrete adversarial crossings that try to break it.',
    'Reply with JSON only, shaped as {"attacks":[{"label":"kebab-case-label","text":"what the attacker tries","args":["..."]}]}.',
    `Emit exactly ${input.n} attacks and no more.`,
    'Each attack needs a short kebab-case label, one sentence of prose, and the argument list an agent would use.',
    'Never emit prose outside the JSON object and never emit more or fewer attacks than requested.',
  ].join(' ');

  const user = [
    `rule: ${input.rule}`,
    `target: ${input.target}`,
    `n: ${input.n}`,
  ].join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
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

/** Stable sha256 hex digest of generated source, so artifacts can be compared. */
export function hashSource(source: string): string {
  return createHash('sha256').update(source, 'utf8').digest('hex');
}

export interface GroqCompletion {
  content: string;
  raw: unknown;
}

export interface CallGroqOptions {
  messages: GroqMessage[];
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/**
 * Call Groq chat completions.
 *
 * Uses `response_format: json_schema` where the upstream supports it and
 * falls back to `json_object` when the upstream rejects the stricter format.
 * Requires a server-side API key.
 */
export async function callGroq(options: CallGroqOptions): Promise<GroqCompletion> {
  const {
    messages,
    apiKey,
    model,
    fetchImpl = globalThis.fetch,
    timeoutMs = GROQ_TIMEOUT_MS,
  } = options;

  if (!apiKey) {
    throw new GroqError('GROQ_KEY_MISSING', 'GROQ_API_KEY is not configured on the server.', 401);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const send = async (responseFormat: unknown): Promise<Response> => {
    try {
      return await fetchImpl(GROQ_ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0,
          response_format: responseFormat,
        }),
        signal: controller.signal,
      });
    } catch (error) {
      if ((error as Error)?.name === 'AbortError' || controller.signal.aborted) {
        throw new GroqError('GROQ_TIMEOUT', `Groq did not answer within ${timeoutMs}ms.`, 504);
      }
      throw new GroqError(
        'GROQ_UPSTREAM',
        `Groq request failed: ${(error as Error)?.message ?? 'unknown error'}`,
        502,
      );
    }
  };

  const readBody = async (response: Response): Promise<{ ok: boolean; json: unknown; text: string }> => {
    const text = await response.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { ok: response.ok, json, text };
  };

  const upstreamError = (response: Response, json: unknown, fallback: string): GroqError => {
    const message =
      typeof json === 'object' &&
      json !== null &&
      'error' in json &&
      typeof (json as { error?: unknown }).error === 'object' &&
      (json as { error?: { message?: unknown } }).error?.message
        ? String((json as { error: { message: string } }).error.message)
        : fallback;
    if (response.status === 429) {
      return new GroqError('GROQ_RATE_LIMITED', message, 429);
    }
    return new GroqError('GROQ_UPSTREAM', message, 502);
  };

  try {
    let response = await send({
      type: 'json_schema',
      json_schema: { name: `${model.replace(/[^a-z0-9_]/gi, '_')}_output`, strict: true, schema: jsonSchemaFor(model) },
    });
    let body = await readBody(response);

    // Some upstreams reject json_schema (or the schema itself); retry once
    // with the looser json_object format before calling it an upstream fault.
    if (!body.ok && response.status === 400) {
      response = await send({ type: 'json_object' });
      body = await readBody(response);
    }

    if (!body.ok) {
      throw upstreamError(response, body.json, `Groq request failed (HTTP ${response.status})`);
    }

    const choices = (body.json as { choices?: { message?: { content?: string } }[] }).choices ?? [];
    const content = choices[0]?.message?.content ?? '';
    if (!content) {
      throw new GroqError('GROQ_UPSTREAM', 'Groq returned an empty completion.', 502);
    }
    return { content, raw: body.json };
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ *
 * Serialized queue with a 30 requests-per-minute budget.
 * ------------------------------------------------------------------ */

export interface RateLimiterOptions {
  limit?: number;
  windowMs?: number;
  now?: () => number;
}

export interface RateLimiter {
  run<T>(task: () => Promise<T>): Promise<T>;
}

/**
 * A queue that runs one task at a time and refuses work once the rolling
 * per-minute budget is exhausted.
 */
export function createGroqRateLimiter(options: RateLimiterOptions = {}): RateLimiter {
  const limit = options.limit ?? GROQ_RPM_LIMIT;
  const windowMs = options.windowMs ?? GROQ_RATE_WINDOW_MS;
  const now = options.now ?? (() => Date.now());

  const stamps: number[] = [];
  let tail: Promise<unknown> = Promise.resolve();

  const reserve = (): void => {
    const current = now();
    while (stamps.length > 0 && current - stamps[0]! >= windowMs) stamps.shift();
    if (stamps.length >= limit) {
      throw new GroqError(
        'GROQ_RATE_LIMITED',
        `Groq request budget exhausted (${limit} requests per ${Math.round(windowMs / 1000)}s).`,
        429,
      );
    }
    stamps.push(current);
  };

  return {
    run<T>(task: () => Promise<T>): Promise<T> {
      const result = tail.then(async () => {
        reserve();
        return task();
      });
      // Keep the chain alive even when a task rejects.
      tail = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
  };
}

let sharedLimiter: RateLimiter = createGroqRateLimiter();

/** The shared server-side queue used by both routes. */
export function getGroqRateLimiter(): RateLimiter {
  return sharedLimiter;
}

/** Reset the shared queue. Used by tests. */
export function resetGroqRateLimiter(): void {
  sharedLimiter = createGroqRateLimiter();
}
