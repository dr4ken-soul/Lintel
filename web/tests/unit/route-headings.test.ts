import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

const countTag = (markup: string, tag: 'h1' | 'h2') =>
  (markup.match(new RegExp(`<${tag}(?:\\s|>)`, 'g')) ?? []).length;

describe('route heading semantics', () => {
  it('gives the vault exactly one h1 and makes the later ledger heading an h2', () => {
    const vault = source('src/app/vault/page.tsx');

    expect(countTag(vault, 'h1')).toBe(1);
    expect(vault).toMatch(/<h2[^>]*id="ledger-heading"[^>]*>\s*Customs Crossing Ledger\s*<\/h2>/);
  });

  it('gives the home route exactly one h1', () => {
    const homePage = source('src/app/page.tsx');
    const homeHero = source('src/components/home-hero.tsx');
    const livingStatuteHome = source('src/components/living-statute-home.tsx');

    expect(countTag(homePage, 'h1') + countTag(homeHero, 'h1') + countTag(livingStatuteHome, 'h1')).toBe(1);
  });

  it('keeps user-facing copy free of em dashes in the audited files', () => {
    for (const path of [
      'src/app/vault/page.tsx',
      'src/app/page.tsx',
      'src/components/home-hero.tsx',
      'src/components/living-statute-home.tsx',
    ]) {
      expect(source(path), path).not.toContain('—');
    }
  });
});
