// Security: the 404 page reads nothing (no data layer, no database), as the candidate site's (apps/candidate/app/not-found-imports.test.ts).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("not-found page", () => {
  it("imports no data layer", () => expect(readFileSync(new URL("not-found.tsx", import.meta.url), "utf8")).not.toMatch(/lib\/|@portal\/db/));
});
