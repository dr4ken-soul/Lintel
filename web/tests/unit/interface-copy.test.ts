import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The interface copy policy is a fixed contract.
 *
 * Every file under web/src is scanned. The scan rejects the em dash (U+2014)
 * and the Unicode glyphs that the icon set forbids (arrows and crosses used
 * as icons). The em dash is rejected everywhere in web/src, comments
 * included, so no exception list is needed. The glyph set is rejected
 * everywhere as well, because a glyph can never be an approved icon.
 */
const EM_DASH = '\u2014';
const EN_DASH = '\u2013';
const BANNED_GLYPHS = /[\u2715\u2197\u2192\u2190\u2191\u2193\u21a9\u27f6]/;

const SOURCE_ROOT = join(process.cwd(), 'src');

function sourceFiles(dir = SOURCE_ROOT): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx|css|json|md)$/.test(entry.name)) out.push(path);
  }
  return out;
}

const files = sourceFiles();

describe('interface copy policy', () => {
  it('finds source files to scan', () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it('keeps em dashes and en dashes out of web/src', () => {
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const path = relative(process.cwd(), file);
      expect(source.includes(EM_DASH), `${path} contains an em dash`).toBe(false);
      expect(source.includes(EN_DASH), `${path} contains an en dash`).toBe(false);
    }
  });

  it('keeps banned Unicode glyphs out of web/src', () => {
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const path = relative(process.cwd(), file);
      expect(BANNED_GLYPHS.test(source), `${path} contains a banned glyph icon`).toBe(false);
    }
  });

  it('renders the statute external link with the approved SVG icon', () => {
    const source = readFileSync(join(SOURCE_ROOT, 'app/s/[statute]/page.tsx'), 'utf8');

    expect(source).toContain('<External');
    expect(source).not.toMatch(/\u2197/);
  });

  it('does not label reference clauses as live registrations', () => {
    const explorer = readFileSync(join(SOURCE_ROOT, 'components/statute-explorer.tsx'), 'utf8');
    const vault = readFileSync(join(SOURCE_ROOT, 'app/vault/page.tsx'), 'utf8');
    expect(explorer).toContain('not live registrations');
    expect(explorer).not.toContain('Armed clauses');
    expect(vault).not.toContain('Armed clauses');
    expect(vault).toContain('Reference clauses');
  });

  it('does not print fallback chain or realm claims in the footer', () => {
    const footer = readFileSync(join(SOURCE_ROOT, 'components/footer.tsx'), 'utf8');
    expect(footer).not.toContain("chainId || 'onyx-1'");
    expect(footer).not.toContain("realmPackage || 'gno.land/r/deployer/lintel'");
    expect(footer).toContain("chainId || 'not available'");
    expect(footer).toContain("realmPackage || 'not available'");
  });

  it('uses words for empty-value fallbacks instead of punctuation', () => {
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const path = relative(process.cwd(), file);
      const fallbacks = source.match(/\|\|\s*'[^']*'/g) ?? [];
      for (const fallback of fallbacks) {
        const value = fallback.replace(/^\|\|\s*'/, '').replace(/'$/, '');
        if (value.length === 0) continue;
        expect(value, `${path} uses a punctuation fallback`).toMatch(/[A-Za-z0-9]/);
      }
    }
  });
});
