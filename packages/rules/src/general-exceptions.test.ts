// Made-up adverts only (CH2). The exception test for the trades DETE excepts; the chef exception has its own tests in chef.test.ts.
import { describe, expect, it } from "vitest";
import { generalException } from "./index";

const CE = "Full C+E licence required.";
const names = (code: string, title: string, desc = "") => generalException(code, title, desc)?.label ?? null;

describe("generalException: the two driver exceptions need the licence stated (CH2)", () => {
  it.each([
    "Full C+E licence required.", "Category CE licence and CPC.", "Must hold a C1E licence", "Licence: CE", "CE licence essential", "HGV class (CE) driver", "E+C licence", "category C1+E", "Valid C + E licence, tacho card",
  ])("8211 with %j shows it", (desc) => {
    expect(generalException("8211", "HGV Driver", desc)).toEqual({
      label: "heavy goods vehicle driver with a CE or C1E licence",
      minimum: "standard",
      conditions: ["You need a category C+E or C1E driving licence."],
    });
  });
  it("8211 shows it from the title too", () => {
    expect(names("8211", "HGV / Articulated Truck Driver (CE)")).not.toBeNull();
    expect(names("8211", "Articulated Truck Drivers C+E Licence")).not.toBeNull();
  });
  it.each([
    "Category C licence only", "Full clean licence", "CE marking on all our products", "CE certified trailers", "Class 1 licence", "C+E licence desirable", "C+E is an advantage", "C+E not required", "", "category c1",
  ])("8211 with %j does not", (desc) => {
    expect(generalException("8211", "HGV Driver", desc)).toBeNull();
  });
  it("8211 needs an HGV driver title, not a mechanic or trainer, and the right code", () => {
    for (const t of ["HGV Mechanic", "HGV Driver Trainer", "Delivery Driver", "Van Driver", "Warehouse Operative", ""]) expect(names("8211", t, CE), t).toBeNull();
    expect(names("8213", "HGV Driver", CE)).toBeNull();
    expect(names("none", "HGV Driver", CE)).toBeNull();
  });
  it.each(["Category D licence", "D+E licence", "D1 licence", "DE licence required", "Licence: D1E", "category DE", "(D1) PCV"])("8213 with %j shows it", (desc) => {
    expect(generalException("8213", "Bus Driver - Galway", desc)).toEqual({
      label: "bus or coach driver with a D, DE, D1 or D1E licence",
      minimum: "standard",
      conditions: ["You need a category D, DE, D1 or D1E driving licence."],
    });
  });
  it.each(["Category B licence", "Full clean driving licence", "D licence desirable", "Category C+E", "", "dance teacher"])("8213 with %j does not", (desc) => {
    expect(generalException("8213", "Bus Driver", desc)).toBeNull();
  });
  it("8213 needs a bus or coach driver title", () => {
    expect(names("8213", "Bus & Coach Drivers", "category D")).not.toBeNull();
    for (const t of ["Bus Mechanic", "Taxi Driver", "Bus Manager"]) expect(names("8213", t, "category D"), t).toBeNull();
  });
});

describe("generalException: the rest are by title (CH2)", () => {
  it.each([
    ["9111", "Dairy Farm Assistant", "dairy or pig farm assistant", "standard"],
    ["9111", "Pig Farm Assistants", "dairy or pig farm assistant", "standard"],
    ["8111", "Meat Processing Operative", "meat processor operative", "lower"],
    ["8111", "Experienced Meat Processor Operative", "meat processor operative", "lower"],
    ["8111", "Meat Deboner", "meat boner or deboner", "standard"],
    ["8111", "Seafood Operative", "seafood operative", "standard"],
    ["8111", "CNC Operator", "computer numerical control operative", "standard"],
    ["8125", "Computer Numerical Control Operatives", "computer numerical control operative", "standard"],
    ["8116", "CNC Operator", "computer numerical control operative", "standard"],
    ["5319", "Steel Fixer", "steel fixer", "standard"],
    ["5319", "Fencing Erector", "fencing operator or erector", "standard"],
    ["5319", "Curtain Waller", "curtain waller", "standard"],
    ["5319", "Plastic Lining Technician", "plastic lining technician", "standard"],
    ["5433", "Fish Filleter", "fish filleter", "standard"],
    ["9119", "Horticulture Worker", "horticulture worker", "lower"],
    ["9119", "Horticultural operative", "horticulture worker", "lower"],
    ["8229", "Concrete Pump Operator", "concrete pump operator", "standard"],
  ])("%s %s", (code, title, label, minimum) => {
    expect(generalException(code, title, "")).toEqual({ label, minimum, conditions: [] });
  });
  it("only meat processor operative and horticulture worker get the lower minimum", () => {
    const lower = [["8111", "Meat Processing Operative"], ["9119", "Horticulture Worker"]];
    for (const [c, t] of lower) expect(generalException(c!, t!, "")?.minimum).toBe("lower");
    expect(generalException("8111", "Seafood Operative", "")?.minimum).toBe("standard");
  });
  it("gives null when the title does not match the code", () => {
    expect(names("9111", "Farm Worker")).toBeNull();
    expect(names("9111", "Dairy Assistant Manager")).toBeNull();
    expect(names("5319", "Bricklayer")).toBeNull();
    expect(names("5319", "Fish Filleter")).toBeNull(); // right title, wrong code
    expect(names("8111", "Butcher")).toBeNull();
    expect(names("8111", "Packing Operative")).toBeNull();
    expect(names("8113", "CNC Operator")).toBeNull(); // 8113 is not on the list
    expect(names("8125", "CNC Machinist")).toBeNull();
    expect(names("8125", "CNC Setter Operator")).toBeNull();
    expect(names("8229", "Concrete Pump Operative")).toBe("concrete pump operator"); // an operative is the operator DETE names
    expect(names("5319", "Fencing Operative")).toBe("fencing operator or erector");
    expect(names("5434", "Head Chef")).toBeNull(); // chefs are chefException
    expect(names("6142", "Paramedic")).toBeNull();
    expect(names("", "")).toBeNull();
  });
});

describe("generalException: hostile input (CH2)", () => {
  const hostile: [string, string][] = [
    ["HGV Driver", "category" + " ".repeat(30_000)],
    ["HGV Driver", "c" + " ".repeat(30_000) + "x"],
    ["HGV Driver", "c ".repeat(15_000)],
    ["HGV Driver", "cat ce ".repeat(5_000)],
    ["HGV Driver", "licence:".repeat(4_000)],
    ["Bus Driver", "d ".repeat(15_000) + "category" + " ".repeat(9_000)],
    ["HGV Driver", "x".repeat(2_000_000)],
    ["hgv ".repeat(100_000), "C+E"],
    ["Bus ".repeat(100_000), "D"],
    ["bus" + "&".repeat(100_000), "D"],
    ["cnc ".repeat(100_000), ""],
    ["\u0000".repeat(500) + "HGV Driver\n" + "x".repeat(500), "C+E"],
  ];
  it.each(hostile.map((h, i) => [i, ...h] as const))("input %i stays fast and never throws", (_i, title, desc) => {
    for (const code of ["8211", "8213", "9111", "8111", "8125", "5319", "5433", "9119", "8229"]) {
      const t = performance.now();
      generalException(code, title, desc);
      expect(performance.now() - t, code).toBeLessThan(100);
    }
  });
  it("handles unicode and odd characters", () => {
    expect(names("8211", "ＨＧＶ Ｄｒｉｖｅｒ", "Ｃ＋Ｅ")).toBeNull();
    expect(names("8211", "HGV Driver", "C‮+E")).toBeNull();
    expect(names("8211", "𝐇𝐆𝐕 Driver", "C+E")).toBeNull();
    expect(names("9111", "Dairy Farm Assistant 🐄", "")).not.toBeNull();
    expect(names("9111", "É".repeat(300) + "Dairy Farm Assistant", "")).toBeNull(); // past the 300-character cap
    expect(generalException("8211", undefined as unknown as string, undefined as unknown as string)).toBeNull();
  });
  it("only reads the first 30,000 characters of the advert", () => {
    expect(names("8211", "HGV Driver", "x".repeat(30_001) + CE)).toBeNull();
    expect(names("8211", "HGV Driver", "x".repeat(29_000) + CE)).not.toBeNull();
  });
});
