import { describe, expect, it } from "vitest";
import { canEditCustomers, canManageTeam, canSeeInvoices } from "@/features/auth/permissions";
import { invitePath } from "@/features/auth/safe-path";
import { currentConsent } from "@/features/customers/consent";
import { customerSearch } from "@/features/customers/search";
import { customerSchema } from "@/features/customers/validation";

describe("customers", () => {
  it("searches phones by digits and names literally", () => {
    expect(customerSearch("98765 432")).toMatchObject({ column: "phone", pattern: "%98765432%" });
    expect(customerSearch("50%_off")).toMatchObject({ column: "name", pattern: "%50\\%\\_off%" });
    expect(customerSearch("  ")).toBeNull();
  });
  it("normalises the mobile number", () => {
    expect(customerSchema.parse({ name: "A", phone: "098765 43210" }).phone).toBe("+919876543210");
    expect(customerSchema.safeParse({ name: "A", phone: "123" }).success).toBe(false);
  });
  it("takes the newest consent decision", () => {
    const events = [false, true].map((granted) => ({ channel: "sms", purpose: "service", granted }));
    expect(currentConsent(events).get("sms:service")?.granted).toBe(false);
  });
});

describe("access", () => {
  it("only redirects to invitations on this site", () => {
    const ok = `/invite/${"a".repeat(64)}`;
    expect(invitePath(ok)).toBe(ok);
    for (const bad of ["https://evil.example", "//evil.example", `${ok}/../x`, null]) expect(invitePath(bad)).toBeNull();
  });
  it("matches the role table", () => {
    expect([canEditCustomers("manager"), canEditCustomers("viewer"), canManageTeam("manager"), canSeeInvoices("technician")]).toEqual([true, false, false, false]);
  });
});
