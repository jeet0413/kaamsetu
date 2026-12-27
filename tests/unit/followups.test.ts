import { describe, expect, it } from "vitest";
import { describeReminder } from "@/features/followups/reminder-text";
import { amcCreateSchema, amcPaidSchema, claimCreateSchema, claimStatusSchema, NEXT_CLAIM_STATUS } from "@/features/followups/validation";

const id = "6f1c1a4e-3c1a-4e51-9f5a-0d0d7c1d2a11";

describe("claim rules", () => {
  it("offers only the moves the database allows", () => {
    expect(NEXT_CLAIM_STATUS.draft).toEqual(["submitted", "withdrawn"]);
    expect(NEXT_CLAIM_STATUS.submitted).toEqual(["approved", "rejected", "withdrawn"]);
    expect(NEXT_CLAIM_STATUS.rejected).toEqual(["submitted"]);
    expect(NEXT_CLAIM_STATUS.approved).toEqual([]);
    expect(NEXT_CLAIM_STATUS.withdrawn).toEqual([]);
  });
  it("turns a blank job into null and rejects a bad one", () => {
    expect(claimCreateSchema.parse({ productId: id, jobId: "" }).jobId).toBeNull();
    expect(claimCreateSchema.safeParse({ productId: id, jobId: "nope" }).success).toBe(false);
  });
  it("rejects an unknown status and an over-long number", () => {
    expect(claimStatusSchema.safeParse({ claimId: id, status: "paid" }).success).toBe(false);
    expect(claimStatusSchema.safeParse({ claimId: id, status: "submitted", reference: "x".repeat(61) }).success).toBe(false);
  });
});

describe("AMC forms", () => {
  const base = { productId: id, start: "2027-01-01", term: "12", visits: "2", price: "4,500.50" };
  it("reads rupees as paise and numbers as numbers", () => {
    expect(amcCreateSchema.parse(base)).toMatchObject({ term: 12, visits: 2, price: 450050 });
  });
  it.each([{ start: "01/01/2027" }, { start: "2027-13-45" }, { term: "18" }, { visits: "5" }, { price: "-1" }, { price: "1.234" }])("rejects %j", (bad) => {
    expect(amcCreateSchema.safeParse({ ...base, ...bad }).success).toBe(false);
  });
  it("needs a positive payment amount and treats a blank date as today", () => {
    expect(amcPaidSchema.safeParse({ id, amount: "0", method: "cash" }).success).toBe(false);
    expect(amcPaidSchema.parse({ id, amount: "500", method: "upi", paidOn: "" })).toMatchObject({ amount: 50000, paidOn: null });
  });
});

describe("reminder wording", () => {
  const r = { subjectId: id, periodKey: "k", dueOn: "2027-03-14", customer: "Agarwal", subject: "Voltas 183V", amountPaise: null, linkId: "abc", customerId: id } as const;
  it("sends each kind to the right page", () => {
    expect(describeReminder({ ...r, kind: "invoice_overdue", subject: "INV/2627/00001", amountPaise: 60000 })).toMatchObject({ href: "/invoices/abc" });
    expect(describeReminder({ ...r, kind: "warranty_expiring" }).href).toBe("/products/abc");
    expect(describeReminder({ ...r, kind: "amc_expiring" }).href).toBe("/amc/abc");
    expect(describeReminder({ ...r, kind: "amc_visit_due" }).href).toBe("/amc/abc");
  });
  it("shows the balance and the date in Indian format", () => {
    const text = describeReminder({ ...r, kind: "invoice_overdue", dueOn: "2027-03-05", amountPaise: 60000 }).detail;
    expect(text).toContain("₹600.00");
    expect(text).toContain("05/03/2027");
  });
  it("never promises cover for a warranty ending", () => {
    expect(describeReminder({ ...r, kind: "warranty_expiring" }).detail).toMatch(/date check only/);
  });
});
