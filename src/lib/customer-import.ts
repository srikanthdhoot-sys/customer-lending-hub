import { z } from "zod";
import { customerInput } from "./device-schema";
import { calcEmi } from "./emi";

export type CustomerImportInput = z.input<typeof customerInput>;

export type ImportedLoanInput = {
  principal: number;
  annual_rate: number;
  months: number;
  start_date: string;
  emis_paid: number;
};

export type CustomerLoanImportItem = {
  customer: CustomerImportInput;
  loan?: ImportedLoanInput;
};

export type ParsedCustomerRow = {
  rowNumber: number;
  name: string;
  phone: string;
  address: string;
  loan?: ImportedLoanInput;
  isExistingCustomer?: boolean;
  status: "ready" | "duplicate" | "invalid";
  reason: string;
};

export type CustomerImportPreview = {
  rows: ParsedCustomerRow[];
  ready: CustomerLoanImportItem[];
  newCustomerCount: number;
  loanCount: number;
  emiPaymentCount: number;
  duplicateCount: number;
  invalidCount: number;
};

export type ExistingLoanRef = {
  customer_id: string;
  principal: number;
  annual_rate: number;
  months: number;
  start_date: string;
};

export type ExistingCustomerRef = {
  id: string;
  name: string;
  phone?: string | null;
};

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_ROWS = 5000;

const NAME_HEADERS = new Set([
  "name",
  "customer",
  "customername",
  "fullname",
  "party",
  "partyname",
  "borrower",
]);
const PHONE_HEADERS = new Set([
  "phone",
  "phonenumber",
  "mobile",
  "mobilenumber",
  "contact",
  "contactnumber",
  "tel",
  "telephone",
]);
const ADDRESS_HEADERS = new Set(["address", "location", "city", "village", "town", "addr"]);
const PAGE_REF_HEADERS = new Set([
  "pageref",
  "page",
  "pageno",
  "pagenumber",
  "ledgerpage",
  "ledgerref",
  "bookpage",
  "folio",
  "foliono",
]);
const ALT_PHONE_HEADERS = new Set([
  "altphone",
  "alternatephone",
  "secondaryphone",
  "altmobile",
  "alternatemobile",
  "phone2",
  "mobile2",
]);
const ID_PROOF_HEADERS = new Set([
  "idproof",
  "id",
  "idref",
  "kyc",
  "aadhaar",
  "aadhar",
  "pan",
  "document",
]);
const GUARANTOR_NAME_HEADERS = new Set([
  "guarantorname",
  "guarantor",
  "reference",
  "refname",
  "referencename",
  "surety",
]);
const GUARANTOR_PHONE_HEADERS = new Set([
  "guarantorphone",
  "guarantormobile",
  "referencephone",
  "refphone",
  "suretyphone",
]);
const NOTES_HEADERS = new Set(["notes", "note", "remarks", "remark", "comment", "comments"]);
const PRINCIPAL_HEADERS = new Set([
  "principal",
  "amount",
  "loanamount",
  "disbursed",
  "disbursedamount",
  "sanctioned",
  "sanctionedamount",
]);
const RATE_HEADERS = new Set([
  "annualrate",
  "interestrate",
  "interest",
  "rate",
  "roi",
  "rateperyear",
  "interestpercent",
  "annualratepercent",
  "interestyear",
  "interestpa",
]);
const MONTHS_HEADERS = new Set([
  "months",
  "tenure",
  "term",
  "duration",
  "totalemis",
  "emis",
  "installments",
  "loantenure",
  "tenuremonths",
]);
const START_DATE_HEADERS = new Set([
  "startdate",
  "loandate",
  "disburseddate",
  "disbursedon",
  "issueddate",
  "issuedon",
  "date",
]);
const EMIS_PAID_HEADERS = new Set([
  "emispaid",
  "paidemis",
  "emipaid",
  "installmentspaid",
  "monthspaid",
  "paidmonths",
  "paidcount",
  "completedemis",
  "noofemispaid",
  "numberofemispaid",
]);

function normalizeHeader(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/** Normalized key for duplicate detection within a single firm. */
export function customerDuplicateKey(customer: { name: string; phone?: string | null }): string {
  const name = customer.name.trim().toLowerCase().replace(/\s+/g, " ");
  const phoneDigits = (customer.phone ?? "").replace(/\D/g, "");
  return `${name}|${phoneDigits}`;
}

/** Normalized key for identifying an identical loan for the same customer. */
export function loanDuplicateKey(
  customerKey: string,
  loan: { principal: number; annual_rate: number; months: number; start_date: string },
): string {
  return `${customerKey}|${Number(loan.principal)}|${Number(loan.annual_rate)}|${Number(loan.months)}|${loan.start_date}`;
}

/** Shift an ISO YYYY-MM-DD date by N months, clamping day-of-month to month end (UTC-safe). */
export function addMonthsClamped(isoDate: string, monthsToAdd: number): string {
  const parts = isoDate.split("-").map(Number);
  const y = parts[0] ?? 0;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  const totalMonths = y * 12 + (m - 1) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const daysInMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const targetDay = Math.min(d, daysInMonth);
  return `${String(targetYear).padStart(4, "0")}-${String(targetMonth).padStart(2, "0")}-${String(targetDay).padStart(2, "0")}`;
}

/** Build deterministic backdated monthly repayment schedules for imported EMIs paid. */
export function buildEmiRepayments(loan: ImportedLoanInput): {
  amount: number;
  paid_on: string;
  note: string;
}[] {
  if (!loan.emis_paid || loan.emis_paid <= 0) return [];
  const emi = calcEmi(loan.principal, loan.annual_rate, loan.months);
  const total = emi * loan.months;
  const items: { amount: number; paid_on: string; note: string }[] = [];
  let sum = 0;
  for (let k = 1; k <= loan.emis_paid; k++) {
    const isFinal = k === loan.months;
    const rawAmount = isFinal ? Math.max(0, total - sum) : emi;
    const amount = Math.round(rawAmount * 100) / 100;
    if (amount <= 0) continue;
    sum += amount;
    items.push({
      amount,
      paid_on: addMonthsClamped(loan.start_date, k),
      note: `Imported EMI ${k}/${loan.months}`,
    });
  }
  return items;
}

function parseNumber(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s%]/g, "");
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/** Accepts YYYY-MM-DD, YYYY/MM/DD, and DD/MM/YYYY or DD-MM-YYYY (India default). */
export function parseImportDate(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  let iso = value;
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(value);
  const ymd = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(value);
  if (dmy) {
    iso = `${dmy[3]}-${dmy[2]!.padStart(2, "0")}-${dmy[1]!.padStart(2, "0")}`;
  } else if (ymd) {
    iso = `${ymd[1]}-${ymd[2]!.padStart(2, "0")}-${ymd[3]!.padStart(2, "0")}`;
  }
  return z.iso.date().safeParse(iso).success ? iso : null;
}

export const importedLoanSchema = z
  .object({
    principal: z.number().finite().positive(),
    annual_rate: z.number().finite().min(0),
    months: z.number().int().positive(),
    start_date: z.iso.date(),
    emis_paid: z.number().int().min(0),
  })
  .refine((l) => l.emis_paid <= l.months, {
    message: "EMIs paid cannot exceed total months.",
  });

/** RFC-4180 CSV parser handling quoted fields, escaped quotes, CRLF/LF, and UTF-8 BOM. */
export function parseCsvMatrix(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else if (ch === "\r") {
      if (source[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (inQuotes) throw new Error("CSV file has an unclosed quote.");
  row.push(cell);
  if (row.some((c) => c.trim().length > 0)) rows.push(row);
  return rows;
}

function cellToString(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    const obj = value as { richText?: { text: string }[]; result?: unknown; text?: unknown };
    if (Array.isArray(obj.richText)) return obj.richText.map((part) => part.text).join("");
    if (obj.result !== undefined) return cellToString(obj.result);
    if (obj.text !== undefined) return cellToString(obj.text);
  }
  return String(value);
}

/** Parse a CSV or XLSX file into a raw 2D string matrix (first worksheet for Excel). */
export async function readCustomerFile(file: File): Promise<string[][]> {
  if (file.size > MAX_IMPORT_BYTES) {
    throw new Error("File is too large (maximum 5 MB).");
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".csv") || file.type === "text/csv") {
    return parseCsvMatrix(await file.text());
  }
  if (
    lower.endsWith(".xlsx") ||
    file.type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ) {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const buffer = await readFileBuffer(file);
    await wb.xlsx.load(buffer);
    const sheet = wb.worksheets[0];
    if (!sheet) throw new Error("The Excel workbook has no sheets.");
    const rows: string[][] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const values = Array.isArray(row.values) ? row.values.slice(1) : [];
      rows.push(values.map(cellToString));
    });
    return rows;
  }
  throw new Error("Choose a .csv or .xlsx file.");
}

function readFileBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === "function") return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error("Could not read file."));
    reader.readAsArrayBuffer(file);
  });
}

function parseLoanColumns(
  rawPrincipal: string,
  rawRate: string,
  rawMonths: string,
  rawStartDate: string,
  rawEmisPaid: string,
): { loan?: ImportedLoanInput; error?: string } {
  const hasAnyLoanValue = [rawPrincipal, rawRate, rawMonths, rawStartDate, rawEmisPaid].some(
    (v) => v.length > 0,
  );
  if (!hasAnyLoanValue) return {};

  const principal = parseNumber(rawPrincipal);
  if (principal === null || principal <= 0) {
    return { error: "Loan amount (Principal) must be a positive number." };
  }
  if (!rawRate) {
    return { error: "Annual interest rate is required for a loan (use 0 for none)." };
  }
  const annual_rate = parseNumber(rawRate);
  if (annual_rate === null || annual_rate < 0) {
    return { error: "Annual interest rate must be 0 or greater." };
  }
  const months = parseNumber(rawMonths);
  if (months === null || !Number.isInteger(months) || months <= 0) {
    return { error: "Months must be a whole number greater than 0." };
  }
  const start_date = parseImportDate(rawStartDate);
  if (!start_date) {
    return { error: "Start date must be a valid date (YYYY-MM-DD or DD/MM/YYYY)." };
  }
  let emis_paid = 0;
  if (rawEmisPaid) {
    const parsedPaid = parseNumber(rawEmisPaid);
    if (parsedPaid === null || !Number.isInteger(parsedPaid) || parsedPaid < 0) {
      return { error: "EMIs paid must be a whole number (0 or more)." };
    }
    if (parsedPaid > months) {
      return { error: `EMIs paid (${parsedPaid}) cannot exceed total months (${months}).` };
    }
    emis_paid = parsedPaid;
  }

  return { loan: { principal, annual_rate, months, start_date, emis_paid } };
}

/** Validate headers/rows, optional backdated loan + EMIs paid, and firm-scoped duplicates. */
export function buildCustomerImportPreview(
  matrix: string[][],
  existingCustomers: ExistingCustomerRef[] | { name: string; phone?: string | null }[],
  skipDuplicates = true,
  existingLoans: ExistingLoanRef[] = [],
): CustomerImportPreview {
  const nonEmpty = matrix.filter((r) => r.some((c) => c.trim().length > 0));
  if (!nonEmpty.length) {
    throw new Error("The file is empty. Include a header row with at least a Name column.");
  }
  const headerRow = nonEmpty[0] ?? [];
  const normalized = headerRow.map(normalizeHeader);
  const nameIdx = normalized.findIndex((h) => NAME_HEADERS.has(h));
  if (nameIdx < 0) {
    throw new Error("Could not find a Name column. Use headers: Name, Phone, Address.");
  }
  const phoneIdx = normalized.findIndex((h) => PHONE_HEADERS.has(h));
  const addressIdx = normalized.findIndex((h) => ADDRESS_HEADERS.has(h));
  const pageRefIdx = normalized.findIndex((h) => PAGE_REF_HEADERS.has(h));
  const altPhoneIdx = normalized.findIndex((h) => ALT_PHONE_HEADERS.has(h));
  const idProofIdx = normalized.findIndex((h) => ID_PROOF_HEADERS.has(h));
  const guarantorNameIdx = normalized.findIndex((h) => GUARANTOR_NAME_HEADERS.has(h));
  const guarantorPhoneIdx = normalized.findIndex((h) => GUARANTOR_PHONE_HEADERS.has(h));
  const notesIdx = normalized.findIndex((h) => NOTES_HEADERS.has(h));
  const principalIdx = normalized.findIndex((h) => PRINCIPAL_HEADERS.has(h));
  const rateIdx = normalized.findIndex((h) => RATE_HEADERS.has(h));
  const monthsIdx = normalized.findIndex((h) => MONTHS_HEADERS.has(h));
  const startDateIdx = normalized.findIndex((h) => START_DATE_HEADERS.has(h));
  const emisPaidIdx = normalized.findIndex((h) => EMIS_PAID_HEADERS.has(h));

  const dataRows = nonEmpty.slice(1);
  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new Error(`Too many rows (maximum ${MAX_IMPORT_ROWS} rows per import).`);
  }

  const existingCustomerKeys = new Set(existingCustomers.map(customerDuplicateKey));
  const custKeyById = new Map<string, string>();
  for (const c of existingCustomers) {
    if ("id" in c && typeof c.id === "string") {
      custKeyById.set(c.id, customerDuplicateKey(c));
    }
  }
  const seenCustomerKeys = new Set(existingCustomerKeys);
  const seenLoanKeys = new Set<string>();
  for (const l of existingLoans) {
    const ck = custKeyById.get(l.customer_id);
    if (ck) seenLoanKeys.add(loanDuplicateKey(ck, l));
  }

  const rows: ParsedCustomerRow[] = [];
  const ready: CustomerLoanImportItem[] = [];
  let newCustomerCount = 0;
  let loanCount = 0;
  let emiPaymentCount = 0;
  let duplicateCount = 0;
  let invalidCount = 0;

  dataRows.forEach((raw, idx) => {
    const cell = (col: number) => (col >= 0 ? (raw[col] ?? "").trim() : "");
    const rawName = cell(nameIdx);
    const rawPhone = cell(phoneIdx);
    const rawAddress = cell(addressIdx);
    const rowNumber = idx + 2;

    const optCell = (col: number) => {
      const v = cell(col);
      return v ? v : undefined;
    };
    const parsedCust = customerInput.safeParse({
      name: rawName,
      phone: rawPhone,
      address: rawAddress,
      ...(optCell(pageRefIdx) !== undefined ? { page_ref: optCell(pageRefIdx) } : {}),
      ...(optCell(altPhoneIdx) !== undefined ? { alt_phone: optCell(altPhoneIdx) } : {}),
      ...(optCell(idProofIdx) !== undefined ? { id_proof: optCell(idProofIdx) } : {}),
      ...(optCell(guarantorNameIdx) !== undefined
        ? { guarantor_name: optCell(guarantorNameIdx) }
        : {}),
      ...(optCell(guarantorPhoneIdx) !== undefined
        ? { guarantor_phone: optCell(guarantorPhoneIdx) }
        : {}),
      ...(optCell(notesIdx) !== undefined ? { notes: optCell(notesIdx) } : {}),
    });
    if (!parsedCust.success) {
      invalidCount++;
      rows.push({
        rowNumber,
        name: rawName,
        phone: rawPhone,
        address: rawAddress,
        status: "invalid",
        reason: rawName ? "One of the customer detail fields is too long." : "Name is required.",
      });
      return;
    }

    const loanParsed = parseLoanColumns(
      cell(principalIdx),
      cell(rateIdx),
      cell(monthsIdx),
      cell(startDateIdx),
      cell(emisPaidIdx),
    );
    if (loanParsed.error) {
      invalidCount++;
      rows.push({
        rowNumber,
        ...parsedCust.data,
        status: "invalid",
        reason: loanParsed.error,
      });
      return;
    }

    const custKey = customerDuplicateKey(parsedCust.data);
    const loan = loanParsed.loan;

    if (!loan) {
      if (skipDuplicates && seenCustomerKeys.has(custKey)) {
        duplicateCount++;
        rows.push({
          rowNumber,
          ...parsedCust.data,
          status: "duplicate",
          reason: "Already in this firm or repeated in file.",
        });
        return;
      }
      seenCustomerKeys.add(custKey);
      newCustomerCount++;
      ready.push({ customer: parsedCust.data });
      rows.push({
        rowNumber,
        ...parsedCust.data,
        status: "ready",
        reason: "Ready to import",
      });
      return;
    }

    const lKey = loanDuplicateKey(custKey, loan);
    if (skipDuplicates && seenLoanKeys.has(lKey)) {
      duplicateCount++;
      rows.push({
        rowNumber,
        ...parsedCust.data,
        loan,
        status: "duplicate",
        reason: "Identical loan already exists for this customer.",
      });
      return;
    }

    const isExistingCustomer = seenCustomerKeys.has(custKey);
    if (!isExistingCustomer) {
      seenCustomerKeys.add(custKey);
      newCustomerCount++;
    }
    seenLoanKeys.add(lKey);
    loanCount++;
    emiPaymentCount += loan.emis_paid;
    ready.push({ customer: parsedCust.data, loan });
    const emiNote = loan.emis_paid > 0 ? ` (${loan.emis_paid} EMI paid)` : "";
    rows.push({
      rowNumber,
      ...parsedCust.data,
      loan,
      isExistingCustomer,
      status: "ready",
      reason: isExistingCustomer
        ? `New loan for existing customer${emiNote}`
        : `Ready with loan${emiNote}`,
    });
  });

  return {
    rows,
    ready,
    newCustomerCount,
    loanCount,
    emiPaymentCount,
    duplicateCount,
    invalidCount,
  };
}

export function downloadCustomerTemplate() {
  const csv = [
    "Name,Page Ref,Phone,Alt Phone,Address,ID Proof,Guarantor Name,Guarantor Phone,Notes,Principal,Annual Rate,Months,Start Date,EMIs Paid",
    '"Asha Sharma","P-12","9820011101","9820011199","Pune","Aadhaar XXXX-1122","Suresh Sharma","9820011188","Shop owner",50000,12,10,2026-06-15,4',
    '"Rajesh Patel","P-13","9820011102","","Nashik","","","","",12000,0,12,2026-09-10,1',
    '"Meera Joshi","P-14","9820011103","","Nagpur","","","","",,,,,',
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "customer-loan-import-template.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
