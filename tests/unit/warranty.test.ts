import { describe, expect, it } from "vitest";
import { checkWarranty, warrantyEndDate } from "@/features/warranty/eligibility";

const base = { purchaseDate: "2025-12-21", warrantyMonths: 12 };

describe("warranty date check", () => {
  it("covers through the day before the anniversary", () => {
    expect(checkWarranty(base, "2026-12-20")).toMatchObject({ status: "within_period", endsOn: "2026-12-20", daysLeft: 0 });
    expect(checkWarranty(base, "2026-12-21")).toMatchObject({ status: "expired", daysLeft: -1 });
  });
  it("clamps month ends and leap days", () => {
    expect(warrantyEndDate("2026-01-31", 1)).toBe("2026-02-28");
    expect(warrantyEndDate("2024-02-29", 12)).toBe("2025-02-28");
    expect(warrantyEndDate("2026-03-01", 1)).toBe("2026-03-31");
  });
  it("adds extended months and flags missing proof", () => {
    expect(checkWarranty({ ...base, extendedMonths: 12 }, "2027-01-01")).toMatchObject({ status: "within_period", needsProof: true });
  });
  it("never guesses from missing or impossible data", () => {
    for (const input of [
      { ...base, purchaseDate: null }, { ...base, warrantyMonths: null },
      { ...base, warrantyMonths: 0 }, { ...base, purchaseDate: "2027-01-01" },
    ]) expect(checkWarranty(input, "2026-12-21").status).toBe("unknown");
  });
});
