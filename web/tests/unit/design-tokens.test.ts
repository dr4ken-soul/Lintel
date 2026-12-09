import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The Lintel design system is a fixed contract. These assertions lock the
 * exact token values so a future edit cannot quietly drift the palette,
 * the radius ceiling or the motion scale.
 */
const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');

const TOKENS: Record<string, string> = {
  paper: '#f6f4ef',
  sheet: '#ffffff',
  ink: '#141413',
  ink2: '#5c5a54',
  ink3: '#6e6b62',
  rule: '#d9d5cb',
  pass: '#0d6e4b',
  halt: '#b42318',
  warn: '#9a6700',
};

describe('global design tokens', () => {
  it('declares exactly the approved palette', () => {
    for (const [name, value] of Object.entries(TOKENS)) {
      expect(css).toContain(`--color-${name}: ${value};`);
    }
  });

  it('keeps the radius ceiling at 2px', () => {
    expect(css).toContain('border-radius: 2px !important;');
    const radiusTokens = [...css.matchAll(/--radius-[\w-]+:\s*([^;]+);/g)].map((match) => match[1]?.trim());
    expect(radiusTokens.length).toBeGreaterThan(0);
    for (const value of radiusTokens) {
      expect(Number.parseFloat(value ?? '0')).toBeLessThanOrEqual(2);
    }
  });

  it('declares the four motion durations and always keeps them on', () => {
    for (const ms of [120, 180, 240, 480]) {
      expect(css).toContain(`--motion-${ms}: ${ms}ms;`);
    }
    expect(css).not.toContain('prefers-reduced-motion');
  });

  it('names the three typefaces', () => {
    expect(css).toContain('--font-display:');
    expect(css).toContain('--font-ui:');
    expect(css).toContain('--font-mono:');
    expect(css).toContain('Newsreader');
    expect(css).toContain('Instrument Sans');
    expect(css).toContain('JetBrains Mono');
  });

  it('uses tabular numerals', () => {
    expect(css).toContain('font-variant-numeric: tabular-nums;');
  });
});
