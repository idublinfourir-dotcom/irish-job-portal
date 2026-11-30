"use client";
// Vercel Web Analytics and Speed Insights (decision #309, 30 Nov 2026): cookieless, scripts and reports on our own origin (/_vercel/...), so CSP
// 'self' covers them and the cookie list (#290) is unchanged. Reset, verify and invite links carry secrets in the query, so every address is cut
// to its path plus the utm_ keys before it leaves the browser; an address that cannot be read is not sent. Admin loads neither.
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";

const KEEP = /^utm_(source|medium|campaign|content|term)$/;

/** The address sent to Vercel: no fragment, no query keys but utm_*. null drops the event. */
export function analyticsUrl(href: string): string | null {
  try {
    const u = new URL(href);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    u.search = new URLSearchParams([...u.searchParams].filter(([k]) => KEEP.test(k))).toString();
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

const clean = <E extends { url: string }>(e: E): E | null => {
  const url = analyticsUrl(e.url);
  return url === null ? null : { ...e, url };
};

/** Page views always; Speed Insights only where a sample rate is given (its Hobby allowance, 10,000 events in 30 days, is shared by the team). */
export function SiteAnalytics({ speedSampleRate }: { speedSampleRate?: number }) {
  return (
    <>
      <Analytics beforeSend={clean} />
      {speedSampleRate ? <SpeedInsights sampleRate={speedSampleRate} beforeSend={clean} /> : null}
    </>
  );
}
