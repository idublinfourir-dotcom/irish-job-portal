// The legal page: reads the public legal route through the data layer and shows its state (legal-view.tsx).
import { Page } from "../_site/chrome";
import { candidateHref, readLegal, readLogin, type Read } from "../../lib/data";
import { LegalView, type Text } from "./legal-view";

export async function LegalPage({ purpose, title }: { purpose: "portal_signup_terms" | "privacy_notice"; title: string }) {
  // EB1: the login only sets the bar's Sign out (Figma 751-26); its session read is the layout's (PERF-6), so a visitor costs nothing more
  const [r, login] = await Promise.all([readLegal(purpose).catch((): Read => ({ status: 500, body: {} })), readLogin().catch(() => null)]);
  const text = r.status === 200 && typeof r.body.body === "string" ? ({ version: String(r.body.version), body: r.body.body, publishedAt: String(r.body.publishedAt) } satisfies Text) : undefined;
  return <Page candidates={candidateHref("/")} signedIn={!!login}><LegalView title={title} status={text ? 200 : r.status === 200 ? 500 : r.status} text={text} /></Page>;
}
