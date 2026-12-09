import type { ReactElement } from 'react';
import Link from 'next/link';
import { NAV_ITEMS } from '@/lib/site';
import { Ledger, Plug, Scan, Vault, type IconProps } from './icons';

const NAV_ICONS: Record<string, (props: IconProps) => ReactElement> = {
  '/': Ledger,
  '/vault': Vault,
  '/inspect': Scan,
  '/integrate': Plug,
};

/**
 * Mobile bottom navigation: a fixed h-16 bar with the four primary
 * destinations. It replaces a hamburger entirely. On mobile there is no
 * collapsed menu, the four tabs are always present.
 */
export function BottomNav() {
  return (
    <nav
      aria-label="Primary mobile"
      className="fixed inset-x-0 bottom-0 z-40 h-16 border-t border-[var(--color-rule)] bg-[var(--color-sheet)] md:hidden"
    >
      <ul className="grid h-16 grid-cols-4">
        {NAV_ITEMS.map((item) => {
          const NavIcon = NAV_ICONS[item.href];
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                className="flex h-16 flex-col items-center justify-center gap-1 px-2 text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--color-ink2)] transition-colors duration-[var(--motion-120)] hover:text-[var(--color-ink)]"
              >
                {NavIcon ? <NavIcon className="h-4 w-4" /> : null}
                {item.short}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
