import { z } from "zod";
import { customerInput } from "./device-schema";

export type CustomerImportInput = z.input<typeof customerInput>;

export type ParsedCustomerRow = {
  rowNumber: number;
  name: string;
  phone: string;
  address: string;
  status: "ready" | "duplicate" | "invalid";
  reason: string;
};

export type CustomerImportPreview = {
  rows: ParsedCustomerRow[];
  ready: CustomerImportInput[];
  duplicateCount: number;
  invalidCount: number;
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
  if (typeof value === "number") {
    return Number.isInteger(value) ? String(value) : String(value);
  }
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

/** Validate headers/rows and flag duplicates against the active firm's existing customers. */
export function buildCustomerImportPreview(
  matrix: string[][],
  existingCustomers: { name: string; phone?: string | null }[],
  skipDuplicates = true,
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

  const dataRows = nonEmpty.slice(1);
  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new Error(`Too many rows (maximum ${MAX_IMPORT_ROWS} customers per import).`);
  }

  const seenKeys = new Set(existingCustomers.map(customerDuplicateKey));
  const rows: ParsedCustomerRow[] = [];
  const ready: CustomerImportInput[] = [];
  let duplicateCount = 0;
  let invalidCount = 0;

  dataRows.forEach((raw, idx) => {
    const rawName = (raw[nameIdx] ?? "").trim();
    const rawPhone = phoneIdx >= 0 ? (raw[phoneIdx] ?? "").trim() : "";
    const rawAddress = addressIdx >= 0 ? (raw[addressIdx] ?? "").trim() : "";
    const rowNumber = idx + 2;

    const parsed = customerInput.safeParse({
      name: rawName,
      phone: rawPhone,
      address: rawAddress,
    });
    if (!parsed.success) {
      invalidCount++;
      rows.push({
        rowNumber,
        name: rawName,
        phone: rawPhone,
        address: rawAddress,
        status: "invalid",
        reason: rawName ? "Phone or address is too long (max 300 chars)." : "Name is required.",
      });
      return;
    }

    const key = customerDuplicateKey(parsed.data);
    if (skipDuplicates && seenKeys.has(key)) {
      duplicateCount++;
      rows.push({
        rowNumber,
        ...parsed.data,
        status: "duplicate",
        reason: "Already in this firm or repeated in file.",
      });
      return;
    }

    seenKeys.add(key);
    ready.push(parsed.data);
    rows.push({
      rowNumber,
      ...parsed.data,
      status: "ready",
      reason: "Ready to import",
    });
  });

  return { rows, ready, duplicateCount, invalidCount };
}

export function downloadCustomerTemplate() {
  const csv = [
    "Name,Phone,Address",
    '"Asha Sharma","9820011101","Pune"',
    '"Rajesh Patel","9820011102","Nashik"',
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "customer-import-template.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
