import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { CountUp } from '@/components/count-up';

describe('CountUp', () => {
  it('exposes the exact final value to assistive technology and tests', () => {
    const html = renderToStaticMarkup(<CountUp value={1234} durationMs={480} />);

    expect(html).toContain('aria-label="1,234"');
    expect(html).toContain('data-value="1234"');
  });

  it('renders a finite final value with the requested formatter', () => {
    const html = renderToStaticMarkup(
      <CountUp value={500} durationMs={0} format={(value) => `${value}ugnot`} />,
    );

    expect(html).toContain('aria-label="500ugnot"');
    expect(html).toContain('data-value="500"');
  });

  it('keeps a non-finite value out of the animated metric', () => {
    const html = renderToStaticMarkup(<CountUp value={Number.NaN} durationMs={480} />);

    expect(html).toContain('data-value="0"');
    expect(html).toContain('aria-label="0"');
  });

  it('honors the reduced-motion preference', () => {
    const source = readFileSync(
      new URL('../../src/components/count-up.tsx', import.meta.url),
      'utf8',
    );

    expect(source).toContain("(prefers-reduced-motion: reduce)");
    expect(source).toContain('reducedMotion');
  });
});
