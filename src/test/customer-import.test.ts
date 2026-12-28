import { webcrypto } from "node:crypto";
import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addMonthsClamped,
  buildCustomerImportPreview,
  buildEmiRepayments,
  customerDuplicateKey,
  parseCsvMatrix,
  parseImportDate,
  readCustomerFile,
} from "@/lib/customer-import";
import {
  addCustomer,
  addCustomers,
  addCustomersAndLoans,
  getLedger,
  setupFirms,
} from "@/lib/device-ledger";
import { ledgerForFirm } from "@/lib/device-schema";
import { loanSummary } from "@/lib/emi";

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

describe("parseCsvMatrix", () => {
  it("parses UTF-8 BOM, CRLF, quoted commas, and escaped quotes", () => {
    const csv = '\uFEFFName,Phone,Address\r\n"Asha, Sharma","98200 ""01""","Pune, MH"\r\n\r\n';
    expect(parseCsvMatrix(csv)).toEqual([
      ["Name", "Phone", "Address"],
      ["Asha, Sharma", '98200 "01"', "Pune, MH"],
    ]);
  });

  it("throws on an unclosed quote", () => {
    expect(() => parseCsvMatrix('Name,Phone\n"Broken,999')).toThrow(/unclosed quote/i);
  });
});

describe("date and EMI schedule helpers", () => {
  it("parses YYYY-MM-DD, YYYY/MM/DD, and Indian DD/MM/YYYY / DD-MM-YYYY dates", () => {
    expect(parseImportDate("2026-03-05")).toBe("2026-03-05");
    expect(parseImportDate("2026/3/5")).toBe("2026-03-05");
    expect(parseImportDate("05/03/2026")).toBe("2026-03-05");
    expect(parseImportDate("5-3-2026")).toBe("2026-03-05");
    expect(parseImportDate("31/02/2026")).toBeNull();
    expect(parseImportDate("invalid")).toBeNull();
  });

  it("shifts dates by months while clamping month ends (UTC-safe)", () => {
    expect(addMonthsClamped("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsClamped("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonthsClamped("2026-11-15", 2)).toBe("2027-01-15");
    expect(addMonthsClamped("2026-06-15", 4)).toBe("2026-10-15");
  });

  it("generates exact backdated EMI repayment schedules including final rounding adjustment", () => {
    const payments = buildEmiRepayments({
      principal: 10000,
      annual_rate: 0,
      months: 3,
      start_date: "2026-01-31",
      emis_paid: 3,
    });
    expect(payments).toEqual([
      { amount: 3333.33, paid_on: "2026-02-28", note: "Imported EMI 1/3" },
      { amount: 3333.33, paid_on: "2026-03-31", note: "Imported EMI 2/3" },
      { amount: 3333.34, paid_on: "2026-04-30", note: "Imported EMI 3/3" },
    ]);
    const totalPaid = payments.reduce((s, p) => s + p.amount, 0);
    expect(totalPaid).toBe(10000);
  });
});

describe("buildCustomerImportPreview", () => {
  it("maps header aliases, flags duplicates within firm/file, and reports invalid rows", () => {
    const preview = buildCustomerImportPreview(
      [
        ["Customer Name", "Mobile Number", "City"],
        ["Asha Sharma", "98200-11101", "Pune"],
        ["Rajesh Patel", "9820011102", "Nashik"],
        ["Rajesh Patel", "98200 11102", "Nashik"],
        ["", "9820011103", "Nagpur"],
        ["Meera Joshi", "9820011104", "Solapur"],
      ],
      [{ name: "asha sharma", phone: "9820011101" }],
      true,
    );

    expect(preview.ready.map((r) => r.customer)).toEqual([
      { name: "Rajesh Patel", phone: "9820011102", address: "Nashik" },
      { name: "Meera Joshi", phone: "9820011104", address: "Solapur" },
    ]);
    expect(preview.newCustomerCount).toBe(2);
    expect(preview.duplicateCount).toBe(2);
    expect(preview.invalidCount).toBe(1);
    expect(preview.rows.map((r) => r.status)).toEqual([
      "duplicate",
      "ready",
      "duplicate",
      "invalid",
      "ready",
    ]);
  });

  it("handles backdated loans, EMIs paid, existing customers getting new loans, and invalid loan rows", () => {
    const existingCustomers = [{ id: "c-asha", name: "Asha Sharma", phone: "9820011101" }];
    const existingLoans = [
      {
        customer_id: "c-asha",
        principal: 50000,
        annual_rate: 12,
        months: 10,
        start_date: "2026-06-15",
      },
    ];
    const preview = buildCustomerImportPreview(
      [
        [
          "Name",
          "Phone",
          "Address",
          "Loan Amount",
          "Interest Rate",
          "Tenure",
          "Loan Date",
          "No. of EMIs Paid",
        ],
        // Exact duplicate loan for existing customer -> duplicate
        ["Asha Sharma", "98200-11101", "Pune", "50,000", "12%", "10", "15/06/2026", "4"],
        // Second distinct backdated loan for existing customer -> ready (no new customer)
        ["Asha Sharma", "9820011101", "Pune", "20000", "0", "10", "01/08/2026", "3"],
        // New customer with backdated loan and 0 EMIs paid
        ["Vikram Rao", "9820011199", "Kolhapur", "₹12,000", "10", "12", "2026-09-10", ""],
        // Invalid: EMIs paid exceeds months
        ["Bad Paid", "9820011188", "Pune", "10000", "12", "6", "2026-06-01", "7"],
        // Invalid: missing rate
        ["No Rate", "9820011177", "Pune", "10000", "", "6", "2026-06-01", "1"],
        // Customer-only row
        ["Meera Joshi", "9820011166", "Nagpur", "", "", "", "", ""],
      ],
      existingCustomers,
      true,
      existingLoans,
    );

    expect(preview.newCustomerCount).toBe(2); // Vikram Rao + Meera Joshi
    expect(preview.loanCount).toBe(2); // Asha's new loan + Vikram's loan
    expect(preview.emiPaymentCount).toBe(3); // 3 from Asha's new loan
    expect(preview.duplicateCount).toBe(1);
    expect(preview.invalidCount).toBe(2);
    expect(preview.rows.map((r) => r.status)).toEqual([
      "duplicate",
      "ready",
      "ready",
      "invalid",
      "invalid",
      "ready",
    ]);
    expect(preview.rows[1]?.reason).toMatch(/existing customer/i);
    expect(preview.rows[3]?.reason).toMatch(/cannot exceed total months/i);
    expect(preview.rows[4]?.reason).toMatch(/interest rate is required/i);
  });

  it("requires a Name header and normalizes duplicate keys", () => {
    expect(() =>
      buildCustomerImportPreview(
        [
          ["Phone", "Address"],
          ["9999900001", "Pune"],
        ],
        [],
      ),
    ).toThrow(/Name column/i);
    expect(customerDuplicateKey({ name: "  Asha   Sharma ", phone: "+91 98200-11101" })).toBe(
      customerDuplicateKey({ name: "asha sharma", phone: "919820011101" }),
    );
  });
});

describe("readCustomerFile", () => {
  it("reads .xlsx workbooks including numeric phone numbers and Excel dates", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Customers");
    ws.addRow([
      "Party Name",
      "Contact",
      "Location",
      "Principal",
      "Rate",
      "Months",
      "Start Date",
      "EMIs Paid",
    ]);
    ws.addRow([
      "Kiran Rao",
      9820012345,
      "Mumbai",
      50000,
      12,
      10,
      new Date("2026-06-15T00:00:00Z"),
      4,
    ]);
    const buffer = await wb.xlsx.writeBuffer();
    const file = {
      name: "customers.xlsx",
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      size: buffer.byteLength,
      arrayBuffer: async () => buffer,
    } as unknown as File;

    const matrix = await readCustomerFile(file);
    const preview = buildCustomerImportPreview(matrix, []);
    expect(preview.ready).toEqual([
      {
        customer: { name: "Kiran Rao", phone: "9820012345", address: "Mumbai" },
        loan: {
          principal: 50000,
          annual_rate: 12,
          months: 10,
          start_date: "2026-06-15",
          emis_paid: 4,
        },
      },
    ]);
  });

  it("rejects unsupported file extensions and oversized files", async () => {
    await expect(
      readCustomerFile({ name: "notes.txt", type: "text/plain", size: 10 } as File),
    ).rejects.toThrow(/\.csv or \.xlsx/i);
    await expect(
      readCustomerFile({ name: "big.csv", type: "text/csv", size: 6 * 1024 * 1024 } as File),
    ).rejects.toThrow(/5 MB/i);
  });
});

describe("addCustomers and addCustomersAndLoans", () => {
  it("imports customer-only rows atomically scoped to the chosen firm", async () => {
    await setupFirms(["RF", "RFC", "ALF"], 0);
    const { firms } = await getLedger();
    const [rf, rfc] = firms;
    if (!rf || !rfc) throw new Error("Expected firms");

    await addCustomer({
      firm_id: rf.id,
      data: { name: "Asha Sharma", phone: "9820011101", address: "Pune" },
    });

    const rfResult = await addCustomers({
      firm_id: rf.id,
      rows: [
        { name: "asha sharma", phone: "98200-11101", address: "Pune" },
        { name: "Rajesh Patel", phone: "9820011102", address: "" },
      ],
      skipDuplicates: true,
    });
    expect(rfResult).toEqual({ ok: true, added: 1, skipped: 1 });

    const rfcResult = await addCustomers({
      firm_id: rfc.id,
      rows: [{ name: "Asha Sharma", phone: "9820011101", address: "Mumbai" }],
      skipDuplicates: true,
    });
    expect(rfcResult).toEqual({ ok: true, added: 1, skipped: 0 });
  });

  it("imports backdated loans and EMIs paid atomically, reuses existing customers, and isolates firms", async () => {
    await setupFirms(["RF", "RFC", "ALF"], 0);
    const { firms } = await getLedger();
    const [rf, rfc] = firms;
    if (!rf || !rfc) throw new Error("Expected firms");

    const res = await addCustomersAndLoans({
      firm_id: rf.id,
      items: [
        {
          customer: { name: "Asha Sharma", phone: "9820011101", address: "Pune" },
          loan: {
            principal: 12000,
            annual_rate: 0,
            months: 12,
            start_date: "2026-06-10",
            emis_paid: 4,
          },
        },
        {
          // Second loan for same customer -> reuses Asha without duplicating her
          customer: { name: "Asha Sharma", phone: "9820011101", address: "Pune" },
          loan: {
            principal: 10000,
            annual_rate: 12,
            months: 10,
            start_date: "2026-08-10",
            emis_paid: 2,
          },
        },
        {
          // Exact duplicate of first loan -> skipped
          customer: { name: "asha sharma", phone: "98200-11101", address: "Pune" },
          loan: {
            principal: 12000,
            annual_rate: 0,
            months: 12,
            start_date: "2026-06-10",
            emis_paid: 4,
          },
        },
      ],
      skipDuplicates: true,
    });
    expect(res).toEqual({
      ok: true,
      customersAdded: 1,
      loansAdded: 2,
      repaymentsAdded: 6,
      skipped: 1,
    });

    const ledger = await getLedger();
    const rfBook = ledgerForFirm(ledger, rf.id);
    const rfcBook = ledgerForFirm(ledger, rfc.id);
    expect(rfBook.customers).toHaveLength(1);
    expect(rfBook.loans).toHaveLength(2);
    expect(rfBook.repayments).toHaveLength(6);
    expect(rfcBook.customers).toHaveLength(0);
    expect(rfcBook.loans).toHaveLength(0);

    // Check backdated summary as of 2026-12-20:
    // First loan (started 2026-06-10, 0%, 12 mo): 6 EMIs due (6000), 4 paid (4000) -> 2000 overdue, 8000 balance.
    const firstLoan = rfBook.loans[0]!;
    const firstPaid = rfBook.repayments
      .filter((p) => p.loan_id === firstLoan.id)
      .reduce((s, p) => s + p.amount, 0);
    const summary = loanSummary(firstLoan, firstPaid, new Date("2026-12-20T00:00:00"));
    expect(summary).toEqual({ emi: 1000, total: 12000, paid: 4000, balance: 8000, overdue: 2000 });
  });
});
