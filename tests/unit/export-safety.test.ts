import { beforeEach, describe, expect, it } from "vitest";
import { csvCell, toCsv } from "@/lib/csv";
import { rateLimit, resetRateLimits } from "@/lib/rate-limit";

describe("csv", () => {
  it("quotes commas, quotes and new lines", () => {
    expect(csvCell('Shah, "Ravi"')).toBe('"Shah, ""Ravi"""');
    expect(csvCell("a\nb")).toBe('"a\nb"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(1180)).toBe("1180");
  });
  it("defuses spreadsheet formulas", () => {
    for (const bad of ["=HYPERLINK(\"x\")", "+1+1", "-2+3", "@SUM(A1)", "\tcmd"]) expect(csvCell(bad).replace(/^"/, "").startsWith("'")).toBe(true);
    expect(csvCell(-500)).toBe("-500");
    expect(csvCell("+919876543210")).toBe("+919876543210");
  });
  it("writes a header, a byte order mark and CRLF rows", () => {
    expect(toCsv(["Name", "Phone"], [["Asha", "+919876543210"]])).toBe("\uFEFFName,Phone\r\nAsha,+919876543210\r\n");
  });
});

describe("rate limit", () => {
  beforeEach(resetRateLimits);
  it("allows up to the limit, then blocks until the window ends", () => {
    for (let i = 0; i < 3; i++) expect(rateLimit("k", 3, 60_000, 1000).ok).toBe(true);
    const blocked = rateLimit("k", 3, 60_000, 2000);
    expect(blocked).toEqual({ ok: false, retryAfterSeconds: 59 });
    expect(rateLimit("k", 3, 60_000, 61_001).ok).toBe(true);
  });
  it("counts each key separately", () => {
    expect(rateLimit("a", 1, 1000, 0).ok).toBe(true);
    expect(rateLimit("b", 1, 1000, 0).ok).toBe(true);
    expect(rateLimit("a", 1, 1000, 1).ok).toBe(false);
  });
});
