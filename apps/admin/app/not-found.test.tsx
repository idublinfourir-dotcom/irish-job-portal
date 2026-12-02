// The admin's own 404 page (Figma "admin bugs", frame 725-25): plain words and a way back, nothing read, not indexed.
import { renderToStaticMarkup as html } from "react-dom/server";
import { describe, expect, it } from "vitest";
import NotFound, { metadata } from "./not-found";

describe("admin not-found page", () => {
  const h = html(<NotFound />);
  it("says the page is not found and links to the overview", () => {
    expect(h).toContain("Page not found");
    expect(h).toContain("We can&#x27;t find that page");
    expect(h).toMatch(/<a [^>]*href="\/">(<span[^>]*><\/span>)?Go to the overview<\/a>/);
    expect(h).not.toMatch(/[\u2013\u2014]|undefined|This page could not be found/);
  });
  it("is never indexed and has the admin title", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(String(metadata.title)).toMatch(/^Page not found, .* admin$/);
  });
});
