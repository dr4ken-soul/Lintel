import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import * as Icons from '@/components/icons';

/**
 * The Lintel icon system is a fixed contract: hand-authored inline SVG,
 * one 24x24 grid, one stroke treatment, no icon library, no emoji and no
 * Unicode glyph standing in for an icon.
 */
const APPROVED_ICONS = [
  'AlertTriangle',
  'ArrowRight',
  'Check',
  'ChevronDown',
  'Clock',
  'Close',
  'Copy',
  'External',
  'Info',
  'Key',
  'Ledger',
  'Motion',
  'OctagonHalt',
  'Plug',
  'Refresh',
  'Scan',
  'ShieldCheck',
  'Spinner',
  'Statutes',
  'Terminal',
  'Vault',
  'Wallet',
] as const;

/** Component source owned by the icon system. */
const ICON_SOURCE_FILES = [
  'bottom-nav.tsx',
  'canvas.tsx',
  'dialog.tsx',
  'footer.tsx',
  'header.tsx',
  'icons.tsx',
  'network-badge.tsx',
  'realm-inspector.tsx',
  'reveal.tsx',
  'statute-explorer.tsx',
  'wallet-connect.tsx',
];

/** Unicode glyphs that must never stand in for an icon. */
const GLYPH_ICONS = /[✕↗→←↑↓↩⟶]/;

function componentSource(name: string): string {
  return readFileSync(join(process.cwd(), 'src/components', name), 'utf8');
}

function componentFiles(dir = join(process.cwd(), 'src/components')): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...componentFiles(path));
    else if (entry.name.endsWith('.tsx')) out.push(path);
  }
  return out;
}

describe('approved icon set', () => {
  it('exports the full approved set', () => {
    for (const name of APPROVED_ICONS) {
      expect(Icons[name], `missing icon export: ${name}`).toBeTypeOf('function');
    }
  });

  it('draws every icon with the exact stroke contract', () => {
    for (const name of APPROVED_ICONS) {
      const Icon = Icons[name];
      const html = renderToStaticMarkup(createElement(Icon, { className: 'h-4 w-4' }));

      expect(html, `${name} viewBox`).toContain('viewBox="0 0 24 24"');
      expect(html, `${name} fill`).toContain('fill="none"');
      expect(html, `${name} stroke`).toContain('stroke="currentColor"');
      expect(html, `${name} stroke width`).toContain('stroke-width="1.75"');
      expect(html, `${name} line cap`).toContain('stroke-linecap="square"');
      expect(html, `${name} line join`).toContain('stroke-linejoin="miter"');
      expect(html, `${name} aria hidden`).toContain('aria-hidden="true"');
    }
  });

  it('declares the stroke contract in the icon source itself', () => {
    const source = componentSource('icons.tsx');
    const svgCount = (source.match(/<svg\b/g) ?? []).length;

    expect(svgCount).toBeGreaterThanOrEqual(APPROVED_ICONS.length);
    for (const fragment of [
      'viewBox="0 0 24 24"',
      'fill="none"',
      'stroke="currentColor"',
      'strokeWidth={1.75}',
      'strokeLinecap="square"',
      'strokeLinejoin="miter"',
      'aria-hidden="true"',
    ]) {
      expect(source).toContain(fragment);
    }
  });
});

describe('UI source', () => {
  it('uses no Unicode glyph icons', () => {
    for (const file of componentFiles()) {
      const source = readFileSync(file, 'utf8');
      expect(source, `${file} contains a Unicode glyph icon`).not.toMatch(GLYPH_ICONS);
    }
  });

  it('keeps user-facing copy free of em dashes', () => {
    for (const file of ICON_SOURCE_FILES) {
      const source = componentSource(file);
      expect(source, `${file} contains an em dash`).not.toContain('—');
    }
  });
});
