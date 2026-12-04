import type { Metadata } from "next";
import { Button, SITE_NAME, Wordmark } from "@portal/ui";

// Any unknown employer address (Figma "Employer BUG", frame 749-20) gets this page instead of Next's bare one, in the style of the candidate site's 404 (C28).
// A visitor gets the bare page, so the card carries the wordmark; a member sees it inside the sidebar. "/" sends a signed-in login to its own home.
// Reads nothing (no data layer, no database); Next still sends status 404.
export const metadata: Metadata = { title: `Page not found, ${SITE_NAME} for employers`, robots: { index: false, follow: false } };

export default function NotFound() {
  return (
    <section className="mx-auto flex max-w-[75rem] flex-col items-center rounded-bento bg-ink px-6 py-14 text-center text-white sm:py-20">
      <Wordmark dark />
      <p aria-hidden className="mt-8 font-heading text-[5rem] font-semibold leading-none text-mint-on-dark sm:text-[6.5rem]">404</p>
      <h1 className="mt-4 text-4xl text-white sm:text-5xl">We can&apos;t find that page</h1>
      <p className="mt-4 max-w-md text-white/75">The link may be old or mistyped.</p>
      <Button href="/" variant="sun" size="lg" className="mt-8">Go to the home page</Button>
    </section>
  );
}
