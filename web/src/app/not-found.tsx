import Link from 'next/link';

/**
 * The 404 halt sheet.
 *
 * An unknown route is a halt, not an error page: it says what happened in
 * the same voice as every other halt sheet in the app, and it offers the way
 * back. The sheet is a server component so it renders with the rest of the
 * chrome, and the route that does not exist answers with HTTP 404.
 */
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-[1400px] items-center px-5 py-16 md:px-8">
      <div className="w-full">
        <p className="section-index">HALT</p>

        <div className="sheet mt-8 p-8 md:p-10">
          <p className="ledger-mono text-[13px] text-[var(--color-ink2)]">404</p>
          <h1 className="mt-4 font-display text-[clamp(28px,4.2vw,52px)] leading-[1] tracking-[-0.05em]">
            This page is not on the statute sheet.
          </h1>
          <p className="mt-5 max-w-[54ch] text-[16px] leading-relaxed text-[var(--color-ink2)]">
            The address you asked for does not match any statute, ledger or crossing in Lintel.
            Nothing was evaluated and no crossing was recorded.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link href="/" className="btn">
              Return to the statute sheet
            </Link>
            <Link href="/integrate" className="btn btn-ghost min-h-[40px] px-4">
              Open the integration guide
            </Link>
          </div>

          <p className="mt-8 border-l-2 border-[var(--color-warn)] pl-4 text-[13px] leading-relaxed text-[var(--color-ink2)]">
            If you followed a statute link and landed here, the link is malformed or carries a
            version this build does not read.
          </p>
        </div>
      </div>
    </main>
  );
}
