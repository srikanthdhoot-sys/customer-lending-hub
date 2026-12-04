import { describe, it, expect } from "vitest";
import { calcEmi } from "../lib/emi";
describe("calcEmi", () => {
  it("matches standard EMI formula", () => {
    expect(Math.round(calcEmi(100000, 12, 12))).toBe(8885);
  });
  it("handles zero interest", () => {
    expect(calcEmi(12000, 0, 12)).toBe(1000);
  });
});
import { loanSummary } from "../lib/emi";
describe("loanSummary", () => {
  it("counts overdue EMIs not yet paid", () => {
    const s = loanSummary({ principal: 12000, annual_rate: 0, months: 12, start_date: "2026-01-10" }, 2000, new Date("2026-04-15T00:00:00"));
    expect(s.overdue).toBe(1000);
    expect(s.balance).toBe(10000);
  });
});
