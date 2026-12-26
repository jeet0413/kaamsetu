import { describe, expect, it } from "vitest";
import { gstSplit, lineTax, paiseToRupeesText, rupeesToPaise, totals, upiLink } from "@/features/billing/money";

describe("rupeesToPaise", () => {
  it.each([["1250", 125000], ["1,250.5", 125050], ["₹99.99", 9999], ["0.05", 5], ["0", 0]])("%s", (input, paise) => expect(rupeesToPaise(input)).toBe(paise));
  it.each(["", "abc", "-5", "1.234", "1e3", "12.", ".5"])("rejects %j", (input) => expect(rupeesToPaise(input)).toBeNull());
});

describe("GST rounding", () => {
  it("rounds each line half up to the paisa", () => {
    expect(lineTax({ quantity: 1, unitPricePaise: 1, gstRatePercent: 18 })).toBe(0);
    expect(lineTax({ quantity: 1, unitPricePaise: 3, gstRatePercent: 18 })).toBe(1);
    expect(lineTax({ quantity: 1, unitPricePaise: 5, gstRatePercent: 18 })).toBe(1);
    expect(lineTax({ quantity: 3, unitPricePaise: 33333, gstRatePercent: 5 })).toBe(5000);
  });
  it("adds the rounded tax of each line", () => {
    const t = totals([
      { quantity: 1, unitPricePaise: 100000, gstRatePercent: 18 },
      { quantity: 2, unitPricePaise: 25050, gstRatePercent: 5 },
      { quantity: 1, unitPricePaise: 4000, gstRatePercent: 0 },
    ]);
    expect(t.subtotal).toBe(154100);
    expect(t.tax).toBe(18000 + 2505);
    expect(t.total).toBe(154100 + 20505);
    expect(t.byRate.map(([r]) => r)).toEqual([0, 5, 18]);
  });
  it("splits tax so CGST plus SGST always equals the tax", () => {
    for (const tax of [0, 1, 2, 3, 20505, 99999]) {
      const s = gstSplit(tax);
      expect(s.cgst + s.sgst).toBe(tax);
      expect(s.sgst - s.cgst).toBeLessThanOrEqual(1);
    }
  });
});

describe("UPI link", () => {
  it("encodes the payee, amount and note", () => {
    const link = upiLink({ vpa: "shop@bank", name: "Cool Care & Co", amountPaise: 118050, note: "INV/2627/00001" });
    expect(link).toBe("upi://pay?pa=shop%40bank&pn=Cool%20Care%20%26%20Co&am=1180.50&cu=INR&tn=INV%2F2627%2F00001");
  });
  it("formats rupees", () => expect(paiseToRupeesText(5)).toBe("0.05"));
});
