import { describe, expect, it } from 'vitest';
import { buildCompileMessages, buildRedteamMessages, parseGroqContent, GROQ_MODEL } from '@/lib/groq';

describe('buildCompileMessages', () => {
  it('asks for a clause specification and names the allowed kinds', () => {
    const messages = buildCompileMessages('Cap any single payout at 1 GNOT');
    const system = messages[0]?.content ?? '';
    expect(system).toContain('MaxSingleOutflow');
    expect(system).toContain('RecipientAllowlist');
    expect(messages[1]?.content).toContain('Cap any single payout at 1 GNOT');
  });
});

describe('buildRedteamMessages', () => {
  it('asks for adversarial cases against the compiled clause', () => {
    const messages = buildRedteamMessages('MaxSingleOutflow', '1000000ugnot');
    expect(messages[1]?.content).toContain('MaxSingleOutflow');
    expect(messages[1]?.content).toContain('1000000ugnot');
  });
});

describe('parseGroqContent', () => {
  it('extracts a JSON object from a fenced code block', () => {
    const parsed = parseGroqContent('```json\n{"clauses":[{"id":"a"}]}\n```');
    expect(parsed).toEqual({ clauses: [{ id: 'a' }] });
  });

  it('extracts a JSON object embedded in prose', () => {
    const parsed = parseGroqContent('Here you go: {"clauses":[]} done');
    expect(parsed).toEqual({ clauses: [] });
  });

  it('returns null when there is no JSON object', () => {
    expect(parseGroqContent('no json here')).toBeNull();
  });
});

describe('GROQ_MODEL', () => {
  it('pins a concrete model id', () => {
    expect(GROQ_MODEL).toMatch(/^[a-z0-9.-]+$/);
  });
});
