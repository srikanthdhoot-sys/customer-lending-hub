import { describe, expect, it } from "vitest";
import {
  matchesQuery,
  SORT_FIELDS,
  sortRows,
  STATUS_FILTERS,
  statusCounts,
  statusesByCustomer,
} from "@/lib/filters";

const PAST = "2020-01-01"; // every EMI of a 12-month loan is due
const FUTURE = "2099-01-01"; // no EMI is due yet

const customers = [{ id: "c1" }, { id: "c2" }, { id: "c3" }, { id: "c4" }];
const loans = [
  {
    id: "l1",
    customer_id: "c1",
    principal: 100000,
    annual_rate: 12,
    months: 12,
    start_date: FUTURE,
  },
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
      {
        id: "l3",
        customer_id: "c5",
        principal: 100000,
        annual_rate: 12,
        months: 12,
        start_date: PAST,
      },
      {
        id: "l4",
        customer_id: "c5",
        principal: 100000,
        annual_rate: 12,
        months: 12,
        start_date: FUTURE,
      },
    ];
    expect(statusesByCustomer(two, both, pays).get("c5")).toBe("Active");
  });
  it("marks a loan with an EMI due within 7 days as Due soon", () => {
    const dueSoonCust = [{ id: "c6" }];
    const dueSoonLoan = [
      {
        id: "l6",
        customer_id: "c6",
        principal: 12000,
        annual_rate: 0,
        months: 12,
        start_date: "2026-03-18",
      },
    ];
    expect(statusesByCustomer(dueSoonCust, dueSoonLoan, [], new Date(2026, 3, 12)).get("c6")).toBe(
      "Due soon",
    );
    expect(statusesByCustomer(dueSoonCust, dueSoonLoan, [], new Date(2026, 3, 10)).get("c6")).toBe(
      "Active",
    );
  });
  it("prioritizes Overdue over Due soon when a customer has both", () => {
    const cust = [{ id: "c7" }];
    const mixed = [
      {
        id: "l7a",
        customer_id: "c7",
        principal: 12000,
        annual_rate: 0,
        months: 12,
        start_date: "2026-01-01",
      },
      {
        id: "l7b",
        customer_id: "c7",
        principal: 12000,
        annual_rate: 0,
        months: 12,
        start_date: "2026-03-18",
      },
    ];
    expect(statusesByCustomer(cust, mixed, [], new Date(2026, 3, 12)).get("c7")).toBe("Overdue");
  });
});

describe("statusCounts", () => {
  it("counts one customer in each bucket plus the all total", () => {
    expect(statusCounts(statusesByCustomer(customers, loans, pays))).toEqual({
      All: 4,
      Active: 1,
      "Due soon": 0,
      Overdue: 1,
      Closed: 1,
      "No loan": 1,
    });
  });
  it("offers exactly the five groups plus All", () => {
    expect([...STATUS_FILTERS]).toEqual([
      "All",
      "Active",
      "Due soon",
      "Overdue",
      "Closed",
      "No loan",
    ]);
  });
});

describe("matchesQuery", () => {
  const govind = { name: "Govind Sharma", phone: "+91 98765 43210" };
  const sonu = { name: "Sonu", phone: null };

  it("matches a name fragment in any case", () => {
    expect(matchesQuery(govind, "gov")).toBe(true);
    expect(matchesQuery(govind, "SHARMA")).toBe(true);
  });
  it("matches phone digits typed without spaces", () => {
    expect(matchesQuery(govind, "98765")).toBe(true);
    expect(matchesQuery(govind, "43210")).toBe(true);
  });
  it("matches a phone typed with spaces or a +91 prefix", () => {
    expect(matchesQuery(govind, "+91 98765")).toBe(true);
    expect(matchesQuery(govind, "98765 43")).toBe(true);
  });
  it("does not match a different name or number", () => {
    expect(matchesQuery(govind, "98766")).toBe(false);
    expect(matchesQuery(sonu, "98765")).toBe(false);
    expect(matchesQuery(sonu, "gov")).toBe(false);
  });
  it("an empty search matches everyone", () => {
    expect(matchesQuery(sonu, "")).toBe(true);
    expect(matchesQuery(sonu, "   ")).toBe(true);
  });
  it("matches page ref, alternate phone, ID proof, and guarantor details", () => {
    const detailed = {
      name: "Asha",
      phone: "9876543210",
      alt_phone: "9123456789",
      page_ref: "Book 2, p. 45",
      id_proof: "PAN ABCDE1234F",
      guarantor_name: "Mahesh Joshi",
      guarantor_phone: "9988776655",
    };
    expect(matchesQuery(detailed, "p. 45")).toBe(true);
    expect(matchesQuery(detailed, "912345")).toBe(true);
    expect(matchesQuery(detailed, "abcde1234f")).toBe(true);
    expect(matchesQuery(detailed, "mahesh")).toBe(true);
    expect(matchesQuery(detailed, "998877")).toBe(true);
  });
});

describe("sortRows", () => {
  const rows = [
    { name: "Sonu", balance: 40000, overdue: 12000 },
    { name: "govind", balance: 90000, overdue: 0 },
    { name: "Amit", balance: 40000, overdue: 500 },
  ];
  const names = (r: typeof rows) => r.map((x) => x.name);

  it("offers exactly name, outstanding balance and overdue", () => {
    expect([...SORT_FIELDS]).toEqual(["name", "balance", "overdue"]);
  });

  it("sorts by name A to Z, ignoring letter case", () => {
    expect(names(sortRows(rows, "name", "asc"))).toEqual(["Amit", "govind", "Sonu"]);
  });

  it("sorts by name Z to A", () => {
    expect(names(sortRows(rows, "name", "desc"))).toEqual(["Sonu", "govind", "Amit"]);
  });

  it("sorts by outstanding balance highest first", () => {
    expect(names(sortRows(rows, "balance", "desc"))).toEqual(["govind", "Amit", "Sonu"]);
  });

  it("sorts by outstanding balance lowest first, ties by name", () => {
    expect(names(sortRows(rows, "balance", "asc"))).toEqual(["Amit", "Sonu", "govind"]);
  });

  it("sorts by overdue amount highest first", () => {
    expect(names(sortRows(rows, "overdue", "desc"))).toEqual(["Sonu", "Amit", "govind"]);
  });

  it("sorts by overdue amount lowest first", () => {
    expect(names(sortRows(rows, "overdue", "asc"))).toEqual(["govind", "Amit", "Sonu"]);
  });

  it("leaves the original list untouched", () => {
    sortRows(rows, "balance", "desc");
    expect(names(rows)).toEqual(["Sonu", "govind", "Amit"]);
  });
});
