import { describe, expect, it } from "vitest";
import { productSchema } from "@/features/products/validation";
import { warrantySummary } from "@/features/warranty/summary";

const base = { purchaseDate: "2025-12-21", warrantyMonths: 12, extendedMonths: 0, proofOnFile: false };

describe("warranty summary", () => {
  it("treats the anniversary as expired", () => {
    expect(warrantySummary(base, "2026-12-21").headline).toBe("Warranty period ended on 20/12/2026");
  });
  it("never promises a free repair", () => {
    const { headline, points } = warrantySummary(base, "2026-06-01");
    expect(headline).toContain("Within the warranty period");
    expect(points.join(" ")).toContain("manufacturer's approval");
    expect(points.join(" ")).toContain("Proof of purchase is not recorded");
  });
  it("admits when records are missing", () => {
    expect(warrantySummary({ ...base, purchaseDate: null }, "2026-06-01").headline).toContain("Cannot tell");
  });
});

describe("product form", () => {
  const input = { customerId: "3f1c2a52-6a2b-4a39-9d57-2c6a4d3f8b10", brand: "Voltas", model: "183V", warrantyType: "manufacturer", soldByBusiness: "no" };
  it("normalises the serial and allows unknown sale facts", () => {
    const parsed = productSchema.parse({ ...input, serial: " ab 12 " });
    expect(parsed.serial).toBe("AB12");
    expect(parsed.soldByBusiness).toBe(false);
    expect(parsed.purchaseDate).toBe("");
  });
  it("rejects future dates and silly months", () => {
    expect(productSchema.safeParse({ ...input, purchaseDate: "2999-01-01" }).success).toBe(false);
    expect(productSchema.safeParse({ ...input, warrantyMonths: "999" }).success).toBe(false);
  });
});
