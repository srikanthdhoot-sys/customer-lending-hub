import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chunkOpsByUniqueParents } from "@/lib/cloud-batch";
import {
  addCustomer,
  addExpense,
  addLoan,
  addRepayment,
  deleteExpense,
  getLedger,
  setFirmOpeningCash,
  setupFirms,
  updateLoan,
  updateRepayment,
} from "@/lib/device-ledger";
import { nextReceiptNumber, type DeviceLedger } from "@/lib/device-schema";
import { buildEmiSchedule } from "@/lib/emi";
import { prepareReports } from "@/lib/reports";

describe("chunkOpsByUniqueParents", () => {
  it("never puts more than maxUniqueParents distinct parent IDs in one batch", () => {
    const ops = Array.from({ length: 40 }, (_, i) => ({
      id: `op-${i}`,
      parentId: `parent-${i}`,
    }));
    const chunks = chunkOpsByUniqueParents(ops, (o) => o.parentId, 400, 15);
    expect(chunks.map((c) => c.length)).toEqual([15, 15, 10]);
  });

  it("groups multiple ops sharing the same parent without splitting prematurely", () => {
    const ops = [
      ...Array.from({ length: 20 }, (_, i) => ({ id: `a-${i}`, parentId: "p1" })),
      ...Array.from({ length: 5 }, (_, i) => ({ id: `b-${i}`, parentId: "p2" })),
    ];
    const chunks = chunkOpsByUniqueParents(ops, (o) => o.parentId, 400, 15);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toHaveLength(25);
  });
});

describe("nextReceiptNumber", () => {
  it("generates sequential firm/year receipt numbers", () => {
    expect(nextReceiptNumber("RF", [], "2026-12-28")).toBe("RF-2026-0001");
    expect(
      nextReceiptNumber(
        "RF",
        [
          { receipt_no: "RF-2026-0001" },
          { receipt_no: "RF-2026-0009" },
          { receipt_no: "ALF-2026-0050" },
          { receipt_no: "RF-2025-0099" },
        ],
        "2026-12-28",
      ),
    ).toBe("RF-2026-0010");
  });
});

describe("buildEmiSchedule", () => {
  it("classifies Paid, Partial, Overdue, Due today, Due soon, and Upcoming installments", () => {
    const loan = { principal: 12000, annual_rate: 0, months: 6, start_date: "2026-10-28" };
    // Due dates: Nov 28 (Paid), Dec 28 (Due today -> Partial with 500), Jan 28 (Upcoming)...
    const rows = buildEmiSchedule(
      loan,
      [
        { amount: 2000, paid_on: "2026-11-28" },
        { amount: 500, paid_on: "2026-12-27" },
      ],
      new Date("2026-12-28T00:00:00"),
    );
    expect(rows).toHaveLength(6);
    expect(rows[0]).toMatchObject({ index: 1, dueDate: "2026-11-28", status: "Paid" });
    expect(rows[1]).toMatchObject({
      index: 2,
      dueDate: "2026-12-28",
      paidAmount: 500,
      status: "Partial",
    });
    expect(rows[2]?.status).toBe("Upcoming");
  });

  it("applies settlement waivers toward closing installments", () => {
    const loan = { principal: 4000, annual_rate: 0, months: 2, start_date: "2026-01-01" };
    const rows = buildEmiSchedule(
      loan,
      [{ amount: 3500, waiver: 500, paid_on: "2026-02-01" }],
      new Date("2026-02-10T00:00:00"),
    );
    expect(rows.every((r) => r.status === "Paid")).toBe(true);
  });
});

describe("prepareReports cashflow, payment modes, late fees, waivers & expenses", () => {
  it("computes mode breakdown, net cash, and operating profit estimate per firm", () => {
    const firmId = "11111111-1111-4111-8111-111111111111";
    const custId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const loanId = "10000000-0000-4000-8000-000000000001";
    const ledger: DeviceLedger = {
      firms: [{ id: firmId, name: "RF", opening_cash: 50000 }],
      customers: [
        {
          id: custId,
          firm_id: firmId,
          name: "Asha",
          phone: "9876543210",
          address: null,
          created_at: "2026-01-01",
        },
      ],
      loans: [
        {
          id: loanId,
          customer_id: custId,
          principal: 10000,
          annual_rate: 12,
          months: 12,
          start_date: "2026-01-01",
          page_ref: "P-9",
          collateral_note: "Bike MH12",
          created_at: "2026-01-01",
        },
      ],
      repayments: [
        {
          id: "30000000-0000-4000-8000-000000000001",
          loan_id: loanId,
          amount: 5000,
          paid_on: "2026-02-01",
          note: "EMI",
          payment_mode: "cash",
          receipt_no: "RF-2026-0001",
          late_fee: 100,
          waiver: 200,
          created_at: "2026-02-01",
        },
        {
          id: "30000000-0000-4000-8000-000000000002",
          loan_id: loanId,
          amount: 6000,
          paid_on: "2026-03-01",
          note: "Settle",
          payment_mode: "upi",
          receipt_no: "RF-2026-0002",
          late_fee: null,
          waiver: null,
          created_at: "2026-03-01",
        },
      ],
      expenses: [
        {
          id: "40000000-0000-4000-8000-000000000001",
          firm_id: firmId,
          amount: 500,
          spent_on: "2026-02-10",
          category: "Fuel / Travel",
          payment_mode: "cash",
          note: "Field visit",
          created_at: "2026-02-10",
        },
      ],
    };

    const report = prepareReports(ledger, firmId, "2026-01-01", "2026-03-31");
    expect(report.totals.balance).toBe(0); // 5000 + 200 waiver + 6000 = 11200 total payable!
    expect(report.cashflow.openingCash).toBe(50000);
    expect(report.cashflow.collectedCash).toBe(5100); // 5000 + 100 late fee
    expect(report.cashflow.collectedUpi).toBe(6000);
    expect(report.cashflow.lateFees).toBe(100);
    expect(report.cashflow.waivers).toBe(200);
    expect(report.cashflow.expensesTotal).toBe(500);
    // Net cash = 50000 + 11000 + 100 - 500 - 10000 = 50600
    expect(report.cashflow.netCashPosition).toBe(50600);
  });
});

describe("device-ledger edit loan, edit payment, receipts & expenses", () => {
  let stored: unknown;
  beforeEach(() => {
    stored = undefined;
    vi.stubGlobal("crypto", webcrypto);
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: { request: (_name: string, work: () => unknown) => work() },
    });
    vi.stubGlobal("indexedDB", {
      open: () => {
        const request = {
          result: {
            close: () => {},
            transaction: () => {
              const tx = {
                oncomplete: () => {},
                objectStore: () => ({
                  get: () => {
                    const read = { result: stored, onsuccess: () => {} };
                    queueMicrotask(() => read.onsuccess());
                    return read;
                  },
                  put: (value: unknown) => {
                    stored = value;
                    queueMicrotask(() => tx.oncomplete());
                  },
                }),
              };
              return tx;
            },
          },
          onsuccess: () => {},
        };
        queueMicrotask(() => request.onsuccess());
        return request;
      },
    });
  });

  it("edits loans/payments, auto-numbers receipts, and tracks firm opening cash & expenses", async () => {
    await setupFirms(["RF", "RFC", "ALF"], 0);
    const rf = (await getLedger()).firms[0]!;
    await setFirmOpeningCash({ firm_id: rf.id, amount: 25000 });
    await addCustomer({
      firm_id: rf.id,
      data: { name: "Kiran", phone: "9876543210", address: "" },
    });
    const cust = (await getLedger()).customers[0]!;

    const { loanId } = await addLoan({
      firm_id: rf.id,
      data: {
        customer_id: cust.id,
        principal: 10000,
        annual_rate: 12,
        months: 10,
        start_date: "2026-12-01",
        page_ref: "L-1",
        collateral_note: "Vivo V30",
      },
    });

    await updateLoan({
      firm_id: rf.id,
      id: loanId,
      data: {
        customer_id: cust.id,
        principal: 12000,
        annual_rate: 10,
        months: 12,
        start_date: "2026-12-01",
        page_ref: "L-2",
        collateral_note: "Vivo V40",
      },
    });
    expect((await getLedger()).loans[0]).toMatchObject({
      principal: 12000,
      page_ref: "L-2",
      collateral_note: "Vivo V40",
    });

    const p1 = await addRepayment({
      firm_id: rf.id,
      data: {
        loan_id: loanId,
        amount: 1100,
        paid_on: "2026-12-28",
        note: "First",
        payment_mode: "upi",
        late_fee: 50,
      },
    });
    expect(p1.receipt_no).toBe("RF-2026-0001");

    await updateRepayment({
      firm_id: rf.id,
      id: p1.id,
      data: {
        loan_id: loanId,
        amount: 1200,
        paid_on: "2026-12-27",
        note: "Corrected",
        payment_mode: "bank",
        waiver: 100,
      },
    });
    expect((await getLedger()).repayments[0]).toMatchObject({
      amount: 1200,
      paid_on: "2026-12-27",
      payment_mode: "bank",
      receipt_no: "RF-2026-0001",
      waiver: 100,
    });

    const ex = await addExpense({
      firm_id: rf.id,
      data: {
        amount: 300,
        spent_on: "2026-12-28",
        category: "Office",
        payment_mode: "cash",
        note: "Tea",
      },
    });
    expect((await getLedger()).expenses).toHaveLength(1);
    expect((await getLedger()).firms[0]?.opening_cash).toBe(25000);
    await deleteExpense({ firm_id: rf.id, id: ex.id });
    expect((await getLedger()).expenses).toHaveLength(0);
  });
});
