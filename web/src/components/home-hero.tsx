/**
 * The approved home hero copy.
 *
 * These two sentences are the approved contract for the home screen: the
 * lead states what Lintel governs, the proof states what it does about it.
 * They are exported so the unit tests can assert them literally.
 */

export const HERO_LEAD =
  'Session caps limit how much an agent can spend. Lintel governs what its code is allowed to do.';

export const HERO_PROOF =
  'Write a plain-language rule, compile it into deterministic Gno, and halt any crossing call that violates it on Onyx.';

export function HomeHero() {
  return (
    <section className="border-b border-[var(--color-rule)]">
      <div className="mx-auto max-w-[1400px] px-5 py-14 md:px-8 md:py-20">
        <p className="eyebrow">The Living Statute Sheet</p>
        <h1 className="mt-6 max-w-[22ch] text-left font-display text-[clamp(34px,5.4vw,72px)] leading-[1.02] tracking-[-0.03em]">
          {HERO_LEAD}
        </h1>
        <p className="mt-6 max-w-[64ch] text-left text-[16px] leading-relaxed text-[var(--color-ink2)]">
          {HERO_PROOF}
        </p>
      </div>
    </section>
  );
}
