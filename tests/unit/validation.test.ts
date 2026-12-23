import { describe, expect, it } from "vitest";
import { credentialsSchema } from "@/features/auth/validation";
import { businessSchema, isValidGstin, normaliseIndianMobile } from "@/features/business/validation";
import { formatDate, formatINR, todayInIndia } from "@/lib/format";

describe("Indian identifiers", () => {
  it("checks the GSTIN check character", () => {
    expect(isValidGstin("27AAPFU0939F1ZV")).toBe(true);
    expect(isValidGstin("27AAPFU0939F1ZA")).toBe(false);
  });
  it("normalises mobile numbers", () => {
    for (const v of ["98765 43210", "+91-9876543210", "919876543210", "09876543210"]) expect(normaliseIndianMobile(v)).toBe("+919876543210");
    expect(normaliseIndianMobile("9198765432")).toBe("+919198765432");
    expect(normaliseIndianMobile("12345")).toBeNull();
  });
  it("accepts a minimal business and rejects a bad PIN", () => {
    const input = { businessName: "Alpha", ownerName: "Priya", branchName: "Main" };
    expect(businessSchema.safeParse(input).success).toBe(true);
    expect(businessSchema.safeParse({ ...input, pincode: "01234" }).success).toBe(false);
  });
  it("validates sign-in input", () => {
    expect(credentialsSchema.safeParse({ email: " a@example.com ", password: "12345678" }).success).toBe(true);
    expect(credentialsSchema.safeParse({ email: "bad", password: "123" }).success).toBe(false);
  });
});

describe("formatting", () => {
  it("uses Indian conventions", () => {
    expect(formatDate("2026-12-21")).toBe("21/12/2026");
    expect(formatINR(12_345_600)).toBe("₹1,23,456.00");
    expect(todayInIndia(new Date("2026-12-20T20:00:00Z"))).toBe("2026-12-21");
  });
});
