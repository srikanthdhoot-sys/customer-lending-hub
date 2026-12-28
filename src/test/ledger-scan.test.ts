import { describe, expect, it } from "vitest";
import {
  createBlankScannedRow,
  normalizeScannedRows,
  parseLooseAmount,
  parseLooseDate,
  scannedRowsToImportItems,
  type ScanDefaults,
} from "@/lib/ledger-scan";

const defaults: ScanDefaults = {
  defaultRate: 12,
  defaultMonths: 12,
  pagePrefix: "Book 1",
};

describe("parseLooseAmount", () => {
  it("parses Indian shorthand and formatted currency amounts", () => {
    expect(parseLooseAmount("50k")).toBe(50_000);
    expect(parseLooseAmount("50K")).toBe(50_000);
    expect(parseLooseAmount("1.5L")).toBe(150_000);
    expect(parseLooseAmount("2 lakh")).toBe(200_000);
    expect(parseLooseAmount("1.25 lakhs")).toBe(125_000);
    expect(parseLooseAmount("₹1,20,000")).toBe(120_000);
    expect(parseLooseAmount("12%")).toBe(12);
    expect(parseLooseAmount(75000)).toBe(75000);
  });

  it("returns null for empty or invalid values", () => {
    expect(parseLooseAmount("")).toBeNull();
    expect(parseLooseAmount(null)).toBeNull();
    expect(parseLooseAmount("abc")).toBeNull();
    expect(parseLooseAmount(Number.NaN)).toBeNull();
  });
});

describe("parseLooseDate", () => {
  it("accepts ISO, DD/MM/YYYY, and 2-digit DD/MM/YY Indian dates", () => {
    expect(parseLooseDate("2026-06-15")).toBe("2026-06-15");
    expect(parseLooseDate("15/06/2026")).toBe("2026-06-15");
    expect(parseLooseDate("15-06-2026")).toBe("2026-06-15");
    expect(parseLooseDate("15/06/26")).toBe("2026-06-15");
    expect(parseLooseDate("5/3/25")).toBe("2025-03-05");
  });

  it("rejects empty or invalid dates", () => {
    expect(parseLooseDate("")).toBeNull();
    expect(parseLooseDate("32/13/2026")).toBeNull();
    expect(parseLooseDate("not a date")).toBeNull();
    expect(parseLooseDate(null)).toBeNull();
  });
});

describe("normalizeScannedRows", () => {
  it("applies default rate/months, prefixes page refs, and preserves valid values", () => {
    const rows = normalizeScannedRows(
      [
        {
          name: "Ramesh Kumar",
          page_ref: "Pg 14",
          phone: "9876543210",
          principal: "1L",
          start_date: "10/01/26",
          emis_paid: "3",
          confidence: "high",
        },
        {
          name: "Suresh Patil",
          page_ref: "Book 1 Pg 15",
          principal: "₹25,000",
          annual_rate: 18,
          months: 10,
          start_date: "2026-02-01",
          emis_paid: 2,
          confidence: "medium",
          warning: "Digit 5 slightly smudged",
        },
      ],
      defaults,
    );

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      name: "Ramesh Kumar",
      page_ref: "Book 1 Pg 14",
      principal: "100000",
      annual_rate: "12",
      months: "12",
      start_date: "2026-01-10",
      emis_paid: "3",
      confidence: "high",
      warning: "",
    });
    expect(rows[1]).toMatchObject({
      name: "Suresh Patil",
      page_ref: "Book 1 Pg 15",
      principal: "25000",
      annual_rate: "18",
      months: "10",
      start_date: "2026-02-01",
      emis_paid: "2",
      confidence: "medium",
      warning: "Digit 5 slightly smudged",
    });
  });

  it("downgrades confidence to low and adds warnings when name or start_date is missing", () => {
    const rows = normalizeScannedRows(
      [{ name: "", principal: "50k", start_date: "bad-date", confidence: "high" }],
      defaults,
    );

    expect(rows[0]?.confidence).toBe("low");
    expect(rows[0]?.warning).toContain("Check start date");
    expect(rows[0]?.warning).toContain("Name unclear");
    expect(rows[0]?.warning).toContain("Missing start date");
    expect(rows[0]?.page_ref).toBe("Book 1");
  });
});

describe("scannedRowsToImportItems", () => {
  it("converts customer-only rows and backdated loan rows cleanly", () => {
    const customerOnly = {
      ...createBlankScannedRow(defaults),
      name: "Anita Sharma",
      phone: "9988776655",
    };
    const withLoan = {
      ...createBlankScannedRow(defaults),
      name: "Mahesh Joshi",
      page_ref: "Book 1 Pg 22",
      principal: "1.2L",
      annual_rate: "15",
      months: "12",
      start_date: "15/06/25",
      emis_paid: "6",
    };

    const result = scannedRowsToImportItems([customerOnly, withLoan]);
    expect(result.errors).toEqual([]);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toEqual({
      customer: {
        name: "Anita Sharma",
        phone: "9988776655",
        address: "",
        page_ref: "Book 1",
      },
    });
    expect(result.items[1]).toEqual({
      customer: {
        name: "Mahesh Joshi",
        phone: "",
        address: "",
        page_ref: "Book 1 Pg 22",
      },
      loan: {
        principal: 120_000,
        annual_rate: 15,
        months: 12,
        start_date: "2025-06-15",
        emis_paid: 6,
      },
    });
  });

  it("reports per-row errors for missing name, missing start date, or emis_paid > months", () => {
    const missingName = createBlankScannedRow(defaults);
    const missingDate = {
      ...createBlankScannedRow(defaults),
      name: "Kiran",
      principal: "50000",
    };
    const tooManyEmis = {
      ...createBlankScannedRow(defaults),
      name: "Vijay",
      principal: "50000",
      months: "6",
      start_date: "2026-01-01",
      emis_paid: "7",
    };

    const result = scannedRowsToImportItems([missingName, missingDate, tooManyEmis]);
    expect(result.items).toEqual([]);
    expect(result.errors).toEqual([
      { rowId: missingName.id, message: "Name is required." },
      { rowId: missingDate.id, message: "Start date is required (YYYY-MM-DD or DD/MM/YYYY)." },
      { rowId: tooManyEmis.id, message: "EMIs paid must be a whole number between 0 and 6." },
    ]);
  });
});
