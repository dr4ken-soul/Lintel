'use client';

import Image from 'next/image';
import Link from 'next/link';
import { NAV_ITEMS } from '@/lib/site';
import { useLintel } from './state-provider';
import { OctagonHalt, ShieldCheck, Info } from './icons';
import { CountUp } from './count-up';

/**
 * Footer with a live colophon.
 *
 * The third column is not a static list of links: it reports the state the
 * app can actually reach, read from the shared network probe, so the footer
 * never claims a chain is live when it is not.
 */
export function Footer() {
  const { state } = useLintel();
  const { state: networkState, blockHeight, chainId, realmPackage } = state.network;

  const statusLabel =
    networkState === 'live' ? 'Onyx live' : networkState === 'offline' ? 'Onyx unreachable' : 'Onyx status unknown';
  const statusClass =
    networkState === 'live'
      ? 'stamp stamp-allowed'
      : networkState === 'offline'
        ? 'stamp stamp-halted'
        : 'stamp stamp-muted';
  const StatusIcon = networkState === 'live' ? ShieldCheck : networkState === 'offline' ? OctagonHalt : Info;

  return (
    <footer className="relative z-10 mt-24 border-t border-[var(--color-ink)] bg-[var(--color-paper)]">
      <div className="mx-auto grid max-w-[1400px] gap-10 px-5 py-14 md:grid-cols-3 md:px-8">
        <div>
          <Image
            src="/lintel-logo-mark.png"
            alt="Lintel"
            width={116}
            height={40}
            className="h-7 w-auto"
          />
          <p className="mt-5 max-w-[36ch] text-[14px] leading-relaxed text-[var(--color-ink2)]">
            Statutes that live onchain, crossings that leave a receipt. Lintel is the
            intelligence layer between an agent&apos;s intent and its execution.
          </p>
        </div>

        <nav aria-label="Footer">
          <h2 className="font-mono text-[10px] uppercase tracking-[0.17em] text-[var(--color-ink3)]">Navigate</h2>
          <ul className="mt-4 space-y-2 text-[14px]">
            {NAV_ITEMS.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="text-[var(--color-ink2)] transition-colors duration-[var(--motion-120)] hover:text-[var(--color-ink)]"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div>
          <h2 className="font-mono text-[10px] uppercase tracking-[0.17em] text-[var(--color-ink3)]">Colophon</h2>
          <span
            className={`stamp mt-4 ${statusClass}`}
            data-testid="footer-network-state"
            data-network-state={networkState}
          >
            <StatusIcon className="h-3.5 w-3.5" />
            {statusLabel}
          </span>
          <ul className="mt-4 space-y-2 font-mono text-[12px] text-[var(--color-ink2)]">
            <li>Chain · {chainId || 'not available'}</li>
            <li>Height · {networkState === 'live' && blockHeight ? <CountUp value={blockHeight} /> : 'unknown'}</li>
            <li>Realm · {realmPackage || 'not available'}</li>
            <li>Type · Newsreader / Instrument Sans / JetBrains Mono</li>
          </ul>
        </div>
      </div>

      <div className="mx-auto flex max-w-[1400px] flex-col gap-2 border-t border-[var(--color-rule)] px-5 py-6 font-mono text-[10px] uppercase tracking-[0.13em] text-[var(--color-ink3)] md:flex-row md:justify-between md:px-8">
        <span>© 2026 Lintel</span>
        <span>Intelligence for the decisive.</span>
      </div>
    </footer>
  );
}
