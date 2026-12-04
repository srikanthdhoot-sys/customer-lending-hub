import { describe, expect, it } from "vitest";
import { customerStatus, loanStatus } from "@/lib/statement";

describe("loanStatus", () => {
  it("is Closed once the balance is paid off", () => {
    expect(loanStatus({ balance: 0, overdue: 0 })).toBe("Closed");
  });
  it("is Overdue while EMIs due are still unpaid", () => {
    expect(loanStatus({ balance: 50000, overdue: 9333 })).toBe("Overdue");
  });
  it("is Active when nothing due is behind", () => {
    expect(loanStatus({ balance: 50000, overdue: 0 })).toBe("Active");
  });
});

describe("customerStatus", () => {
  it("is No loan when the customer has nothing lent", () => {
    expect(customerStatus([])).toBe("No loan");
  });
  it("is Overdue if any one loan is behind", () => {
    expect(customerStatus(["Active", "Overdue", "Closed"])).toBe("Overdue");
  });
  it("is Closed only when every loan is closed", () => {
    expect(customerStatus(["Closed", "Closed"])).toBe("Closed");
    expect(customerStatus(["Closed", "Active"])).toBe("Active");
  });
});
