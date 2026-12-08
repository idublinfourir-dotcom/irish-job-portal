import { describe, expect, it } from "vitest";
import { chefException, fastFoodWord } from "./index";

describe("chefException: DETE's five named chef roles (CH1)", () => {
  it("gives 5 years for executive, head and sous chef, and chef de cuisine", () => {
    for (const t of ["Head Chef", "Sous Chef", "sous chef", "Executive Chef", "Chef de Cuisine / Head Chef", "Head Chef (Middle Eastern Cusine)"]) expect(chefException(t), t).toEqual({ role: "executive, head or sous chef", years: 5 });
  });
  it("gives 2 years for chef de partie and commis chef", () => {
    for (const t of ["Chef de Partie", "Chef De Partie ( Indian Curry & Tandoor)", "Demi Chef de Partie", "CDP - Hotel"]) expect(chefException(t)?.years, t).toBe(2);
    expect(chefException("Commis Chef")).toEqual({ role: "commis chef", years: 2 });
  });
  it("names no role for titles DETE does not name", () => {
    for (const t of ["Junior Sous Chef", "Commis Waiter", "Commis", "Chef", "Pastry Chef", "Kitchen Porter", "Cook", "Head of Kitchen Operations", "", "Software Engineer"]) expect(chefException(t), t).toBeNull();
  });
  it("stays fast on hostile input", () => {
    const t = performance.now();
    for (const h of ["chef ".repeat(60), "sous ".repeat(60), "de ".repeat(100), "x".repeat(300)]) chefException(h);
    expect(performance.now() - t).toBeLessThan(50);
  });
});

describe("fastFoodWord: fast food outlets are outside the exception (CH1)", () => {
  it("finds the words and chains", () => {
    expect(fastFoodWord("EDDIE ROCKETS (IRELAND) LIMITED", "Head Chef", "")).toMatch(/eddie rockets/i);
    expect(fastFoodWord("Coco Queens Wok Chinese Takeaway Limited", "Chef de Partie", "")).toMatch(/takeaway/i);
    expect(fastFoodWord("X Ltd", "Commis Chef", "A busy fast-food outlet in Cork")).toMatch(/fast-food/i);
    expect(fastFoodWord("Y Ltd", "Sous Chef", "kebab and chipper")).toMatch(/kebab/i);
  });
  it("leaves ordinary restaurants and hotels alone", () => {
    expect(fastFoodWord("CHAWKES WOODFIRED PIZZA LIMITED", "Chef de Partie", "wood-fired pizza restaurant")).toBeNull();
    expect(fastFoodWord("Dromoland Castle", "Sous Chef", "fine dining, burgers on the bar menu")).toBeNull();
  });
  it("stays fast on a long hostile advert", () => {
    const t = performance.now();
    fastFoodWord("a".repeat(300), "b".repeat(300), "take ".repeat(10_000) + "fast ".repeat(10_000));
    expect(performance.now() - t).toBeLessThan(100);
  });
});
