import { describe, expect, it } from "vitest";
import { agencyWord, chefException, fastFoodWord, placementWord } from "./index";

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
    expect(fastFoodWord("Y Ltd", "Sous Chef", "kebab and chipper")).toMatch(/chipper/i);
    // from the 8 Dec hand check of the dry run: a takeaway named in two words, a takeaway the company description names, a counter inside a supermarket
    expect(fastFoodWord("AALIYAH SPICE FOODS LIMITED", "Commis Chef", "Aaliyah Spice Foods Limited T/A Seven Spice Chinese Take Away, Deansrath Shopping Centre")).toMatch(/take away/i);
    expect(fastFoodWord("Chef Garden Limited", "Head Chef", "HEAD CHEF required for Chef Garden, Tyrrelstown Plaza.", "Chinese takeaway shop")).toMatch(/takeaway/i);
    expect(fastFoodWord("SL DASKA BUSINESS MANAGEMENT LIMITED", "Chef De Partie", "T/A Sushi Circle Clonakilty is hiring Chef De Partie to work at Inside Scally’s SuperValu Clonakilty")).toMatch(/supervalu/i);
    expect(fastFoodWord("Z Ltd", "Chef de Partie", "Our kebab shop on Main Street")).toMatch(/kebab shop/i);
  });
  it("leaves ordinary restaurants and hotels alone", () => {
    expect(fastFoodWord("CHAWKES WOODFIRED PIZZA LIMITED", "Chef de Partie", "wood-fired pizza restaurant")).toBeNull();
    expect(fastFoodWord("Dromoland Castle", "Sous Chef", "fine dining, burgers on the bar menu")).toBeNull();
    // an Indian restaurant's kebab section is not a kebab shop (8 Dec hand check: two such adverts were refused)
    expect(fastFoodWord("ALSAYA HOLDINGS LIMITED", "Chef de Partie", "Take responsibility for an assigned kitchen section, including grill, curry, tandoor, kebab or starters.", "CAFE & INDIAN Restaurant")).toBeNull();
    expect(fastFoodWord("Virginia Park Lodge", "Sous chef", "fine dining and à la carte", "Hotel")).toBeNull();
  });
  it("stays fast on a long hostile advert", () => {
    const t = performance.now();
    fastFoodWord("a".repeat(300), "b".repeat(300), "take ".repeat(10_000) + "fast ".repeat(10_000));
    expect(performance.now() - t).toBeLessThan(100);
  });
});

describe("agencyWord: a recruitment firm describing itself is not the employer (CH1)", () => {
  it("finds the firm's own words, and leaves ordinary hiring words alone", () => {
    expect(agencyWord("Consultory and Recruitment")).toMatch(/recruitment/i); // 8 Dec hand check: posted a chef job for a client
    expect(agencyWord("Staffing solutions for hotels")).toMatch(/staffing/i);
    // 8 Dec dry run: the five go-between firms among the live chef jobs, by their description or their name
    for (const t of ["HR Consultancy & Talent Solutions", "Activities of Employment Placement Agencies", "Immigration Services", "Consultancy Services", "MWEDS GLOBAL ADVISORY LIMITED\nConsultancy Services", "EUCONNEKT IMMIGRATION SERVICES LIMITED"]) expect(agencyWord(t), t).not.toBeNull();
    for (const about of ["Restaurant", "Hotel", "We are recruiting passionate people for our kitchen", "Japanese Restaurant", "The Consulate Bar\nGastro pub", "Hotel and Restaurant", ""]) expect(agencyWord(about), about).toBeNull();
  });
  it("stays fast on huge input", () => {
    const t = performance.now();
    agencyWord("recruit ".repeat(100_000));
    expect(performance.now() - t).toBeLessThan(100);
  });
});

describe("the CH2 hand check go-betweens (8 Dec)", () => {
  it("agencyWord: a recruiter or labour provider by its own description; a restaurant's hiring words stay", () => {
    for (const t of ["HOLLILANDER LIMITED\nRecruiting Healthcare professionals (Nurses and Healthcare Assistants) to Nursing Homes", "Kilkenny Carlow Farm Relief Services\nProviding farm labour", "Labour supply to farms"])
      expect(agencyWord(t), t).not.toBeNull();
    for (const t of ["We are recruiting passionate people for our kitchen", "Dairy farm", "Homecare Providers in Galway city and county", "Farm services Ltd\nDairy Farming"]) expect(agencyWord(t), t).toBeNull();
  });
  it("placementWord: a worker placed with a third party; a home care firm's client and a direct employer's subcontractors stay", () => {
    for (const t of ["5 x Dairy Farm Assistant required to work with Ivan, subcontractor of Western Brand Group Unlimited Company", "FRS Recruitment are currently recruiting on behalf of Lotus Care",
      "Our client, Pudaxa Limited, based in Donabate, Co. Dublin", "recruiting 20 HGV / Truck Drivers for agency assignments in Dublin"]) expect(placementWord(t), t).not.toBeNull();
    for (const t of ["Pay due care and attention to all aspects of care duties carried out on behalf of the client", "Work with site supervisors, landscapers, and subcontractors to complete projects",
      "We support our clients in their own homes", "We are recruiting 4 Computer Numerical Control (CNC) Operators", ""]) expect(placementWord(t), t).toBeNull();
  });
  it("stays fast on huge input", () => {
    const t = performance.now();
    placementWord("our client ".repeat(100_000));
    agencyWord("recruiting ".repeat(100_000));
    expect(performance.now() - t).toBeLessThan(100);
  });
});
