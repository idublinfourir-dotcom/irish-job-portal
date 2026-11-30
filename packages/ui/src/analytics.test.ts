import { describe, expect, it } from "vitest";
import { analyticsUrl } from "./analytics";

// #309: what Vercel Web Analytics and Speed Insights receive as the page address. Unit only: no network, no browser.
const SITE = "https://www.irishworkpermit.ie";

describe("analyticsUrl", () => {
  it("drops the query and fragment of reset, verify and invite links", () => {
    expect(analyticsUrl(`${SITE}/reset-password?token=s3cret-token&callbackURL=%2Faccount#top`)).toBe(`${SITE}/reset-password`);
    expect(analyticsUrl(`${SITE}/verify?token=abc.def.ghi`)).toBe(`${SITE}/verify`);
    expect(analyticsUrl(`https://employers.irishworkpermit.ie/invite?code=XYZ&email=a%40b.ie`)).toBe("https://employers.irishworkpermit.ie/invite");
  });
  it("keeps only the five utm_ keys, in their order", () => {
    expect(analyticsUrl(`${SITE}/jobs?sector=it&utm_source=news&token=x&utm_campaign=dec`)).toBe(`${SITE}/jobs?utm_source=news&utm_campaign=dec`);
    expect(analyticsUrl(`${SITE}/?UTM_SOURCE=a&utm_sourcex=b&utm_=c&xutm_medium=d`)).toBe(`${SITE}/`);
  });
  it("keeps the path as it is", () => expect(analyticsUrl(`${SITE}/jobs/senior-chef-dublin-1a2b`)).toBe(`${SITE}/jobs/senior-chef-dublin-1a2b`));
  it("sends nothing for an address it cannot read or that is not a web address", () => {
    for (const bad of ["", "not a url", "/relative/path", "javascript:alert(1)", "data:text/html,<b>x</b>", "file:///etc/passwd"]) expect(analyticsUrl(bad)).toBeNull();
  });
  // No wall-clock bound (a loaded runner makes one flaky): URL and URLSearchParams parse in one pass, and the filter is one regex test per key.
  it("hostile input: a 1 MB query is cut and nothing of it is kept", () => {
    expect(analyticsUrl(`${SITE}/jobs?${"a=1&".repeat(250_000)}token=${"x".repeat(10_000)}`)).toBe(`${SITE}/jobs`);
  });
});
