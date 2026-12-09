import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { BottomNav } from '@/components/bottom-nav';
import { Canvas } from '@/components/canvas';
import { Footer } from '@/components/footer';
import { Header } from '@/components/header';
import { StateProvider } from '@/components/state-provider';
import './globals.css';

/**
 * The type system is fixed by the Lintel specification:
 * Newsreader for display, Instrument Sans for UI, JetBrains Mono for
 * chain artifacts. The files are self-hosted so the build never depends on
 * a font CDN at deploy time.
 */
const newsreader = localFont({
  src: [
    { path: '../fonts/newsreader-latin.woff2', weight: '400 600', style: 'normal' },
    { path: '../fonts/newsreader-italic-latin.woff2', weight: '400', style: 'italic' },
  ],
  variable: '--font-newsreader',
  display: 'swap',
  fallback: ['Iowan Old Style', 'Georgia', 'serif'],
});

const instrument = localFont({
  src: [{ path: '../fonts/instrument-sans-latin.woff2', weight: '400 700', style: 'normal' }],
  variable: '--font-instrument',
  display: 'swap',
  fallback: ['ui-sans-serif', 'system-ui', 'sans-serif'],
});

const jetbrains = localFont({
  src: [{ path: '../fonts/jetbrains-mono-latin.woff2', weight: '400 500', style: 'normal' }],
  variable: '--font-jetbrains',
  display: 'swap',
  fallback: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
});

export const metadata: Metadata = {
  title: {
    default: 'Lintel — statutes that live onchain',
    template: '%s · Lintel',
  },
  description:
    'Lintel compiles plain-language rules into living onchain statutes and records every crossing in a customs ledger.',
  icons: {
    icon: '/icon.png',
    shortcut: '/icon.png',
    apple: '/icon.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#F6F4EF',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${newsreader.variable} ${instrument.variable} ${jetbrains.variable}`}>
      <body>
        <StateProvider>
          <a className="skip-link" href="#main">
            Skip to content
          </a>
          <Canvas />
          <div className="shell">
            <Header />
            <main id="main" className="shell-main">
              {children}
            </main>
            <Footer />
          </div>
          <BottomNav />
        </StateProvider>
      </body>
    </html>
  );
}
