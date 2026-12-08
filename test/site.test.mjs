import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('landing page includes brand, value proposition and primary action', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /Lintel/);
  assert.match(html, /Clarity at the <em>point of decision/);
  assert.match(html, /Start building/);
  assert.match(html, /viewport/);
});

test('stylesheet provides responsive design and brand tokens', async () => {
  const css = await readFile(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /--ink:/);
  assert.match(css, /@media \(max-width:/);
});
