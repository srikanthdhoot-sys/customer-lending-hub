import { describe, it, expect } from "vitest";
import {
  calcEmi,
  daysUntilDue,
  isDueSoon,
  loanSummary,
  nextDueDate,
  splitAmountByLoan,
  splitPrincipalInterest,
} from "../lib/emi";

describe("calcEmi", () => {
  it("uses simple interest: 1 lakh at 12% for 12 months = 1,12,000 total", () => {
    expect(calcEmi(100000, 12, 12) * 12).toBeCloseTo(112000);
  });
  it("handles zero interest", () => {
    expect(calcEmi(12000, 0, 12)).toBe(1000);
  });
});

describe("loanSummary", () => {
  it("counts overdue EMIs not yet paid", () => {
    const s = loanSummary(
      { principal: 12000, annual_rate: 0, months: 12, start_date: "2026-01-10" },
      2000,
      new Date("2026-04-15T00:00:00"),
    );
    expect(s.overdue).toBe(1000);
    expect(s.balance).toBe(10000);
  });

  it("does not mark repeating-decimal EMIs as overdue ₹0 after paying all due EMIs", () => {
    // 2,00,000 at 12% for 18 months => total 2,36,000 => EMI 13,111.1111...
    const loan = { principal: 200000, annual_rate: 12, months: 18, start_date: "2026-09-01" };
    const today = new Date("2026-12-28T00:00:00");
    // 3 backdated EMIs rounded to 2 decimals: 3 * 13111.11 = 39333.33
    const s1 = loanSummary(loan, 39333.33, today);
    expect(s1.overdue).toBe(0);
    expect(isDueSoon(loan, 39333.33, today)).toBe(true);
    expect(nextDueDate(loan, 39333.33)).toBe("2027-01-01");
    // Also works when paid in whole rounded rupees: 3 * 13111 = 39333
    const s2 = loanSummary(loan, 39333, today);
    expect(s2.overdue).toBe(0);
    expect(isDueSoon(loan, 39333, today)).toBe(true);
  });

  it("advances nextDueDate when 1 rounded whole-rupee EMI is paid on a 24-month loan", () => {
    // 2,00,000 at 12% for 24 months => EMI 10,333.3333...
    const loan = { principal: 200000, annual_rate: 12, months: 24, start_date: "2026-09-01" };
    expect(nextDueDate(loan, 10333)).toBe("2026-11-01");
    expect(nextDueDate(loan, 10333.33)).toBe("2026-11-01");
  });
});

describe("nextDueDate and isDueSoon", () => {
  it("computes the next unpaid due date with month-end clamping", () => {
    const loan = { principal: 12000, annual_rate: 0, months: 12, start_date: "2026-01-31" };
    expect(nextDueDate(loan, 0)).toBe("2026-02-28");
    expect(nextDueDate(loan, 1000)).toBe("2026-03-31");
    expect(nextDueDate(loan, 12000)).toBeNull();
  });

  it("computes calendar day difference accurately", () => {
    expect(daysUntilDue("2026-04-20", new Date(2026, 3, 15))).toBe(5);
    expect(daysUntilDue("2026-04-15", new Date(2026, 3, 15))).toBe(0);
    expect(daysUntilDue("2026-04-10", new Date(2026, 3, 15))).toBe(-5);
  });

  it("flags active non-overdue loans due within 7 days", () => {
    const loan = { principal: 12000, annual_rate: 0, months: 12, start_date: "2026-03-18" };
    // First EMI due 2026-04-18.
    expect(isDueSoon(loan, 0, new Date(2026, 3, 12))).toBe(true); // 6 days away
    expect(isDueSoon(loan, 0, new Date(2026, 3, 11))).toBe(true); // 7 days away
    expect(isDueSoon(loan, 0, new Date(2026, 3, 10))).toBe(false); // 8 days away
    expect(isDueSoon(loan, 0, new Date(2026, 3, 20))).toBe(false); // overdue
    expect(isDueSoon(loan, 12000, new Date(2026, 3, 12))).toBe(false); // closed
  });
});

describe("splitPrincipalInterest", () => {
  it("splits total, paid, and balance proportionally for flat simple interest", () => {
    // 1,00,000 at 12% for 12 months => 1,12,000 total (12,000 interest).
    // Half paid (56,000) => 50,000 principal + 6,000 interest paid & remaining.
    const split = splitPrincipalInterest(100000, 12, 12, 56000);
    expect(split.totalPrincipal).toBeCloseTo(100000);
    expect(split.totalInterest).toBeCloseTo(12000);
    expect(split.paidPrincipal).toBeCloseTo(50000);
    expect(split.paidInterest).toBeCloseTo(6000);
    expect(split.balancePrincipal).toBeCloseTo(50000);
    expect(split.balanceInterest).toBeCloseTo(6000);
  });

  it("handles zero interest and overpayments cleanly", () => {
    const split = splitPrincipalInterest(12000, 0, 12, 15000);
    expect(split.paidPrincipal).toBe(12000);
    expect(split.paidInterest).toBe(0);
    expect(split.balancePrincipal).toBe(0);
    expect(split.balanceInterest).toBe(0);
  });

  it("splits an individual payment amount proportionally", () => {
    const part = splitAmountByLoan({ principal: 100000, annual_rate: 12, months: 12 }, 11200);
    expect(part.principal).toBeCloseTo(10000);
    expect(part.interest).toBeCloseTo(1200);
  });
});
