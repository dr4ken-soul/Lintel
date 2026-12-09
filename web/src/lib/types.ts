/**
 * Shared request/response contracts for the Groq-backed API routes.
 *
 * The compiler turns a rule into inspectable Gno source; the red-team route
 * turns the same rule into concrete attack cases. Both contracts are exact:
 * the routes validate with zod and return these shapes verbatim.
 */

export type CompileParamType = 'string' | 'int' | 'bool' | 'address' | 'duration' | 'amount';

export interface CompileParam {
  name: string;
  type: CompileParamType;
  value: string | number | boolean;
}

export interface CompileRequestBody {
  /** Plain-language rule to compile. */
  rule: string;
  /** Realm the generated Gno source belongs to. */
  target: string;
  /** Optional function name inside the target realm. */
  func?: string;
  /** Identifier the generated clause is registered under. */
  clauseId: string;
  /** Network the clause is meant for. */
  network: string;
}

export interface CompileResponseBody {
  /** Gno source exactly as the model emitted it. */
  gno: string;
  /** Typed parameters the generated source depends on. */
  params: CompileParam[];
  /** sha256 of the Gno source, so the artifact can be compared. */
  hash: string;
  model: 'openai/gpt-oss-120b';
  elapsedMs: number;
}

export interface RedteamRequestBody {
  /** Plain-language rule being attacked. */
  rule: string;
  /** Realm the attacks target. */
  target: string;
  /** How many attacks to generate (1..5). */
  n: number;
}

export interface RedteamAttack {
  label: string;
  text: string;
  args: string[];
}

export interface RedteamResponseBody {
  attacks: RedteamAttack[];
  model: 'qwen/qwen3.8-27b';
  elapsedMs: number;
}

export interface ApiErrorBody {
  error: string;
  code: 'INVALID_INPUT' | 'GROQ_KEY_MISSING' | 'GROQ_RATE_LIMITED' | 'GROQ_UPSTREAM' | 'GROQ_TIMEOUT';
}
