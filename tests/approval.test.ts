import { describe, expect, it } from "vitest";
import {
  extractSpokenAllergens,
  extractSpokenBudgetRupees,
  isExplicitOrderApproval,
} from "@/agent/approval";

describe("Genie approval classifier", () => {
  it("accepts clear unambiguous approvals", () => {
    expect(isExplicitOrderApproval("yes")).toBe(true);
    expect(isExplicitOrderApproval("Yes, please.")).toBe(true);
    expect(isExplicitOrderApproval("confirm")).toBe(true);
    expect(isExplicitOrderApproval("place the order")).toBe(true);
    expect(isExplicitOrderApproval("go ahead")).toBe(true);
    expect(isExplicitOrderApproval("haan kar do")).toBe(true);
  });

  it("rejects edits, hedges, questions, and refusals ('yes, but...' never orders)", () => {
    expect(isExplicitOrderApproval("yes, but add a coke")).toBe(false);
    expect(isExplicitOrderApproval("yes but make it less spicy")).toBe(false);
    expect(isExplicitOrderApproval("ok wait change the address")).toBe(false);
    expect(isExplicitOrderApproval("yes?")).toBe(false);
    expect(isExplicitOrderApproval("no")).toBe(false);
    expect(isExplicitOrderApproval("cancel it")).toBe(false);
    expect(isExplicitOrderApproval("maybe later")).toBe(false);
  });
});

describe("spoken constraint extraction", () => {
  it("extracts spoken rupee limits", () => {
    expect(extractSpokenBudgetRupees("order something spicy under 300")).toBe(300);
    expect(extractSpokenBudgetRupees("dinner below ₹350")).toBe(350);
    expect(extractSpokenBudgetRupees("max Rs. 450")).toBe(450);
    expect(extractSpokenBudgetRupees("something nice")).toBeNull();
  });

  it("extracts additive allergens including 'nuts'", () => {
    expect(extractSpokenAllergens("no peanuts please")).toContain("peanuts");
    expect(extractSpokenAllergens("avoid nuts")).toContain("nuts");
    expect(extractSpokenAllergens("I am allergic to soy")).toContain("soy");
    expect(extractSpokenAllergens("jain food, gluten free")).toContain("gluten");
  });
});
