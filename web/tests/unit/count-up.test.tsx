import { describe, expect, it } from 'vitest';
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

  it('keeps a fractional final value exact in the accessible name', () => {
    const html = renderToStaticMarkup(<CountUp value={1.5} durationMs={480} />);

    expect(html).toContain('aria-label="1.5"');
    expect(html).toContain('data-value="1.5"');
  });

  it('keeps a non-finite value out of the animated metric', () => {
    const html = renderToStaticMarkup(<CountUp value={Number.NaN} durationMs={480} />);

    expect(html).toContain('data-value="unavailable"');
    expect(html).toContain('aria-label="not available"');
    expect(html).toContain('not available');
  });
});
