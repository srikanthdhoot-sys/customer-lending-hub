import { describe, expect, it } from "vitest";
import { STATUS_FILTERS, statusCounts, statusesByCustomer } from "@/lib/filters";

const PAST = "2020-01-01"; // every EMI of a 12-month loan is due
const FUTURE = "2099-01-01"; // no EMI is due yet

const customers = [{ id: "c1" }, { id: "c2" }, { id: "c3" }, { id: "c4" }];
const loans = [
  { id: "l1", customer_id: "c1", principal: 100000, annual_rate: 12, months: 12, start_date: FUTURE },
  { id: "l2", customer_id: "c2", principal: 100000, annual_rate: 12, months: 12, start_date: PAST },
  { id: "l3", customer_id: "c3", principal: 100000, annual_rate: 12, months: 12, start_date: PAST },
];
const pays = [{ loan_id: "l3", amount: 112000 }]; // total payable of l3 is 1,12,000

describe("statusesByCustomer", () => {
  it("marks a loan with nothing due yet as Active", () => {
    expect(statusesByCustomer(customers, loans, pays).get("c1")).toBe("Active");
  });
  it("marks a loan with unpaid EMIs as Overdue", () => {
    expect(statusesByCustomer(customers, loans, pays).get("c2")).toBe("Overdue");
  });
  it("marks a fully paid loan as Closed", () => {
    expect(statusesByCustomer(customers, loans, pays).get("c3")).toBe("Closed");
  });
  it("marks a customer with no loans as No loan", () => {
    expect(statusesByCustomer(customers, loans, pays).get("c4")).toBe("No loan");
  });
  it("is Active when one loan is closed and another is still running", () => {
    const two = [{ id: "c5" }];
    const both = [
      { id: "l3", customer_id: "c5", principal: 100000, annual_rate: 12, months: 12, start_date: PAST },
      { id: "l4", customer_id: "c5", principal: 100000, annual_rate: 12, months: 12, start_date: FUTURE },
    ];
    expect(statusesByCustomer(two, both, pays).get("c5")).toBe("Active");
  });
});

describe("statusCounts", () => {
  it("counts one customer in each bucket plus the all total", () => {
    expect(statusCounts(statusesByCustomer(customers, loans, pays))).toEqual({
      All: 4,
      Active: 1,
      Overdue: 1,
      Closed: 1,
      "No loan": 1,
    });
  });
  it("offers exactly the four groups plus All", () => {
    expect([...STATUS_FILTERS]).toEqual(["All", "Active", "Overdue", "Closed", "No loan"]);
  });
});
