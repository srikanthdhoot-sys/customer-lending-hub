import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";
import type { DeviceLedger } from "@/lib/device-schema";
import { downloadReport, reportExcel } from "@/lib/report-excel";
import { localDate, prepareReports } from "@/lib/reports";

const RF = "11111111-1111-4111-8111-111111111111";
const RFC = "22222222-2222-4222-8222-222222222222";
const C_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const C_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C_OTHER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const L_A = "10000000-0000-4000-8000-000000000001";
const L_B = "10000000-0000-4000-8000-000000000002";
const L_FUTURE = "10000000-0000-4000-8000-000000000003";
const L_OTHER = "20000000-0000-4000-8000-000000000001";

function sampleLedger(): DeviceLedger {
  return {
    firms: [
      { id: RF, name: "RF & Co." },
      { id: RFC, name: "RFC" },
    ],
    customers: [
      {
        id: C_A,
        firm_id: RF,
        name: "Asha",
        phone: "9999900001",
        address: null,
        created_at: "2026-01-01",
      },
      {
        id: C_B,
        firm_id: RF,
        name: "Bharat",
        phone: null,
        address: null,
        created_at: "2026-01-05",
      },
      {
        id: C_OTHER,
        firm_id: RFC,
        name: "Secret RFC",
        phone: "8888800001",
        address: null,
        created_at: "2026-01-01",
      },
    ],
    loans: [
      // 12,000 at 0% for 12 months => EMI 1,000. Started 2026-01-10.
      {
        id: L_A,
        customer_id: C_A,
        principal: 12000,
        annual_rate: 0,
        months: 12,
        start_date: "2026-01-10",
        created_at: "2026-01-10",
      },
      // 24,000 at 0% for 12 months => EMI 2,000. Started 2026-01-10.
      {
        id: L_B,
        customer_id: C_B,
        principal: 24000,
        annual_rate: 0,
        months: 12,
        start_date: "2026-01-10",
        created_at: "2026-01-10",
      },
      // Future loan after end date (2026-05-01) — must be excluded as of 2026-04-15.
      {
        id: L_FUTURE,
        customer_id: C_A,
        principal: 5000,
        annual_rate: 12,
        months: 5,
        start_date: "2026-05-01",
        created_at: "2026-05-01",
      },
      // Other firm loan — must never leak into RF reports.
      {
        id: L_OTHER,
        customer_id: C_OTHER,
        principal: 99000,
        annual_rate: 0,
        months: 10,
        start_date: "2026-01-10",
        created_at: "2026-01-10",
      },
    ],
    repayments: [
      {
        id: "30000000-0000-4000-8000-000000000001",
        loan_id: L_A,
        amount: 1000,
        paid_on: "2026-02-10",
        note: "RCPT-1",
        created_at: "2026-02-10",
      },
      {
        id: "30000000-0000-4000-8000-000000000002",
        loan_id: L_A,
        amount: 500,
        paid_on: "2026-03-10",
        note: "RCPT-2",
        created_at: "2026-03-10",
      },
      // Future payment after end date — must be excluded from balances/overdue as of 2026-04-15.
      {
        id: "30000000-0000-4000-8000-000000000003",
        loan_id: L_B,
        amount: 6000,
        paid_on: "2026-04-20",
        note: "FUTURE",
        created_at: "2026-04-20",
      },
      // Other firm repayment — must never leak into RF reports.
      {
        id: "30000000-0000-4000-8000-000000000004",
        loan_id: L_OTHER,
        amount: 9900,
        paid_on: "2026-02-15",
        note: "RFC-ONLY",
        created_at: "2026-02-15",
      },
    ],
    expenses: [],
  };
}

describe("prepareReports", () => {
  it("formats local dates as YYYY-MM-DD", () => {
    expect(localDate(new Date(2026, 0, 5))).toBe("2026-01-05");
  });

  it("isolates firms, respects inclusive dates, and computes balances/overdue as of end date", () => {
    const ledger = sampleLedger();
    const report = prepareReports(ledger, RF, "2026-01-10", "2026-04-15");

    expect(report.firm).toBe("RF & Co.");
    expect(
      report.entries.map((e) => [e.date, e.customer, e.type, e.lent, e.collected, e.note]),
    ).toEqual([
      ["2026-01-10", "Asha", "Loan issued", 12000, 0, ""],
      ["2026-01-10", "Bharat", "Loan issued", 24000, 0, ""],
      ["2026-02-10", "Asha", "Payment received", 0, 1000, "RCPT-1"],
      ["2026-03-10", "Asha", "Payment received", 0, 500, "RCPT-2"],
    ]);

    expect(report.monthly).toEqual([
      { month: "2026-01", loans: 2, payments: 0, lent: 36000, collected: 0 },
      { month: "2026-02", loans: 0, payments: 1, lent: 0, collected: 1000 },
      { month: "2026-03", loans: 0, payments: 1, lent: 0, collected: 500 },
    ]);

    // As of 2026-04-15, 3 EMIs are due for loans started 2026-01-10.
    // Bharat: 3 * 2000 - 0 = 6000 overdue (future payment on 04-20 excluded).
    // Asha:   3 * 1000 - 1500 = 1500 overdue.
    expect(report.overdue.map((r) => [r.customer, r.paid, r.balance, r.overdue])).toEqual([
      ["Bharat", 0, 24000, 6000],
      ["Asha", 1500, 10500, 1500],
    ]);

    expect(report.totals).toEqual({
      lent: 36000,
      collected: 1500,
      balance: 34500,
      overdue: 7500,
    });
  });

  it("excludes activity before 'from' while keeping earlier loans in end-date balances", () => {
    const ledger = sampleLedger();
    const report = prepareReports(ledger, RF, "2026-03-01", "2026-04-15");

    expect(report.entries).toHaveLength(1);
    expect(report.entries[0]?.note).toBe("RCPT-2");
    expect(report.totals).toEqual({
      lent: 0,
      collected: 500,
      balance: 34500,
      overdue: 7500,
    });
  });

  it("keeps RFC completely isolated from RF", () => {
    const report = prepareReports(sampleLedger(), RFC, "2026-01-01", "2026-04-15");
    expect(report.entries.every((e) => e.customer === "Secret RFC")).toBe(true);
    expect(report.totals).toEqual({
      lent: 99000,
      collected: 9900,
      balance: 89100,
      overdue: 19800,
    });
  });

  it("rejects invalid firms and invalid date ranges", () => {
    const ledger = sampleLedger();
    expect(() => prepareReports(ledger, "missing", "2026-01-01", "2026-04-15")).toThrow(
      /valid firm/i,
    );
    expect(() => prepareReports(ledger, RF, "2026-04-15", "2026-01-01")).toThrow(
      /valid date range/i,
    );
    expect(() => prepareReports(ledger, RF, "bad-date", "2026-04-15")).toThrow(/valid date range/i);
  });

  it("computes proportional principal and interest split for collections and balances", () => {
    const ledger: DeviceLedger = {
      firms: [{ id: RF, name: "RF" }],
      customers: [
        {
          id: C_A,
          firm_id: RF,
          name: "Asha",
          phone: "9876543210",
          address: null,
          created_at: "2026-01-01",
        },
      ],
      loans: [
        {
          id: L_A,
          customer_id: C_A,
          principal: 100000,
          annual_rate: 12,
          months: 12,
          start_date: "2026-01-01",
          created_at: "2026-01-01",
        },
      ],
      repayments: [
        {
          id: "30000000-0000-4000-8000-000000000099",
          loan_id: L_A,
          amount: 11200,
          paid_on: "2026-02-01",
          note: "EMI 1",
          created_at: "2026-02-01",
        },
      ],
      expenses: [],
    };
    const report = prepareReports(ledger, RF, "2026-01-01", "2026-04-01");
    expect(report.split.collectedPrincipal).toBeCloseTo(10000);
    expect(report.split.collectedInterest).toBeCloseTo(1200);
    expect(report.split.balancePrincipal).toBeCloseTo(90000);
    expect(report.split.balanceInterest).toBeCloseTo(10800);
    expect(report.overdue[0]?.nextDue).toBe("2026-03-01");
  });
});

function readBlobBuffer(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read blob"));
    reader.readAsArrayBuffer(blob);
  });
}

describe("reportExcel and downloadReport", () => {
  it("builds a matching firm-scoped workbook with Summary, Ledger, Monthly activity, and Overdue sheets", async () => {
    const report = prepareReports(sampleLedger(), RF, "2026-01-10", "2026-04-15");
    const blob = await reportExcel(report);
    const buffer = await readBlobBuffer(blob);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);

    expect(wb.worksheets.map((ws) => ws.name)).toEqual([
      "Summary",
      "Ledger",
      "Monthly activity",
      "Overdue",
      "Expenses",
    ]);

    const summary = wb.getWorksheet("Summary")!;
    expect(summary.getRow(1).getCell(2).value).toBe("RF & Co.");
    expect(summary.getRow(4).getCell(2).value).toBe(36000);
    expect(summary.getRow(5).getCell(2).value).toBe(1500);
    expect(summary.getRow(6).getCell(2).value).toBe(34500);
    expect(summary.getRow(7).getCell(2).value).toBe(7500);

    const ledgerSheet = wb.getWorksheet("Ledger")!;
    expect(ledgerSheet.rowCount).toBe(5); // header + 4 entries
    const serialized = JSON.stringify(wb.worksheets.map((ws) => ws.getSheetValues()));
    expect(serialized).not.toContain("Secret RFC");
    expect(serialized).not.toContain("RFC-ONLY");

    const monthlySheet = wb.getWorksheet("Monthly activity")!;
    expect(monthlySheet.rowCount).toBe(4); // header + 3 active months

    const overdueSheet = wb.getWorksheet("Overdue")!;
    expect(overdueSheet.rowCount).toBe(3); // header + Bharat + Asha
    expect(overdueSheet.getRow(2).getCell(1).value).toBe("Bharat");
    expect(overdueSheet.getRow(2).getCell(7).value).toBe(6000);
  });

  it("sanitizes the download filename and revokes the object URL", () => {
    vi.useFakeTimers();
    const createObjectURL = vi.fn(() => "blob:mock");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });

    let capturedDownload = "";
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      capturedDownload = this.download;
    });

    const report = prepareReports(sampleLedger(), RF, "2026-01-10", "2026-04-15");
    downloadReport(new Blob(["test"]), report);

    expect(capturedDownload).toBe("RF-Co-reports-2026-01-10-to-2026-04-15.xlsx");
    vi.advanceTimersByTime(30_000);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock");

    clickSpy.mockRestore();
    vi.useRealTimers();
  });
});
