import Image from 'next/image';
import Link from 'next/link';
import { NAV_ITEMS } from '@/lib/site';
import { NetworkBadge } from './network-badge';
import { ArrowRight } from './icons';

/**
 * Global header.
 *
 * Desktop: h-14 with the full primary nav.
 * Mobile: h-12, logo plus live status only. The four-tab bottom bar
 * carries navigation, so there is no hamburger anywhere in the product.
 */
export function Header() {
  return (
    <header className="sticky top-0 z-30 h-12 border-b border-[var(--color-rule)] bg-[var(--color-paper)] md:h-14">
      <div className="mx-auto flex h-full max-w-[1400px] items-center justify-between gap-4 px-5 md:px-8">
        <Link
          href="/"
          className="flex items-center gap-3"
          aria-label="Lintel, home"
        >
          <Image
            src="/lintel-logo-mark.png"
            alt="Lintel"
            width={116}
            height={40}
            className="h-6 w-auto md:h-7"
            priority
          />
          <span className="sr-only">Lintel</span>
        </Link>

        <nav aria-label="Primary" className="hidden md:block">
          <ul className="flex items-center gap-8 text-[13px]">
            {NAV_ITEMS.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="text-[var(--color-ink2)] transition-colors duration-[var(--motion-120)] hover:text-[var(--color-ink)]">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-3">
          <NetworkBadge />
          <Link href="/integrate" className="btn hidden min-h-[36px] px-4 md:inline-flex">
            Start building
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </header>
  );
}
