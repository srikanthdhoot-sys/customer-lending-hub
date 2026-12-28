import { parseImportDate, type CustomerLoanImportItem } from "./customer-import";
import { customerInput } from "./device-schema";

export type ScanConfidence = "high" | "medium" | "low";

export type ScannedLedgerRow = {
  id: string;
  name: string;
  page_ref: string;
  phone: string;
  alt_phone: string;
  address: string;
  id_proof: string;
  guarantor_name: string;
  guarantor_phone: string;
  notes: string;
  principal: string;
  annual_rate: string;
  months: string;
  start_date: string;
  emis_paid: string;
  confidence: ScanConfidence;
  warning: string;
};

export type ScanDefaults = {
  defaultRate: number;
  defaultMonths: number;
  pagePrefix: string;
};

function makeId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Parse Indian shorthand amounts like "50k", "1.5L", "2 lakh", "₹1,20,000". */
export function parseLooseAmount(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[₹,\s]/g, "");
  if (!cleaned) return null;
  const lakh = /^(\d+(?:\.\d+)?)(?:l|lac|lakh|lakhs)$/.exec(cleaned);
  if (lakh) return Math.round(Number(lakh[1]) * 100_000);
  const thousand = /^(\d+(?:\.\d+)?)k$/.exec(cleaned);
  if (thousand) return Math.round(Number(thousand[1]) * 1000);
  const plain = Number(cleaned.replace(/%$/, ""));
  return Number.isFinite(plain) ? plain : null;
}

/** Accept YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, or DD/MM/YY (India 20xx). */
export function parseLooseDate(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  if (!v) return null;
  const shortDmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2})$/.exec(v);
  if (shortDmy) {
    return parseImportDate(`${shortDmy[1]}/${shortDmy[2]}/20${shortDmy[3]}`);
  }
  return parseImportDate(v);
}

function asStr(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v).trim();
}

export function createBlankScannedRow(defaults: ScanDefaults): ScannedLedgerRow {
  return {
    id: makeId(),
    name: "",
    page_ref: defaults.pagePrefix.trim(),
    phone: "",
    alt_phone: "",
    address: "",
    id_proof: "",
    guarantor_name: "",
    guarantor_phone: "",
    notes: "",
    principal: "",
    annual_rate: String(defaults.defaultRate),
    months: String(defaults.defaultMonths),
    start_date: "",
    emis_paid: "0",
    confidence: "high",
    warning: "",
  };
}

/** Normalize raw OCR JSON rows into editable ScannedLedgerRow items with sensible defaults. */
export function normalizeScannedRows(
  rawRows: unknown[],
  defaults: ScanDefaults,
): ScannedLedgerRow[] {
  const prefix = defaults.pagePrefix.trim();
  return rawRows
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => {
      const warnings: string[] = [];
      const name = asStr(item["name"]);
      let pageRef = asStr(item["page_ref"]);
      if (!pageRef && prefix) pageRef = prefix;
      else if (pageRef && prefix && !pageRef.toLowerCase().includes(prefix.toLowerCase())) {
        pageRef = `${prefix} ${pageRef}`;
      }

      const rawPrincipal = parseLooseAmount(item["principal"]);
      const principal = rawPrincipal !== null && rawPrincipal > 0 ? String(rawPrincipal) : "";

      const rawRate = parseLooseAmount(item["annual_rate"]);
      const annualRate =
        rawRate !== null && rawRate >= 0 ? String(rawRate) : String(defaults.defaultRate);

      const rawMonths = parseLooseAmount(item["months"]);
      const months =
        rawMonths !== null && Number.isInteger(rawMonths) && rawMonths > 0
          ? String(rawMonths)
          : String(defaults.defaultMonths);

      const parsedDate = parseLooseDate(item["start_date"]);
      const startDate = parsedDate ?? "";
      if (asStr(item["start_date"]) && !parsedDate) {
        warnings.push("Check start date");
      }

      const rawPaid = parseLooseAmount(item["emis_paid"]);
      const emisPaid =
        rawPaid !== null && Number.isInteger(rawPaid) && rawPaid >= 0 ? String(rawPaid) : "0";

      const rawConf = asStr(item["confidence"]).toLowerCase();
      let confidence: ScanConfidence =
        rawConf === "low" || rawConf === "medium" || rawConf === "high" ? rawConf : "medium";
      if (!name || (principal && !startDate)) {
        confidence = "low";
        if (!name) warnings.push("Name unclear");
        if (principal && !startDate) warnings.push("Missing start date");
      }

      const note = asStr(item["notes"]);
      const rawWarning = asStr(item["warning"]);
      if (rawWarning) warnings.push(rawWarning);

      return {
        id: makeId(),
        name,
        page_ref: pageRef,
        phone: asStr(item["phone"]),
        alt_phone: asStr(item["alt_phone"]),
        address: asStr(item["address"]),
        id_proof: asStr(item["id_proof"]),
        guarantor_name: asStr(item["guarantor_name"]),
        guarantor_phone: asStr(item["guarantor_phone"]),
        notes: note,
        principal,
        annual_rate: annualRate,
        months,
        start_date: startDate,
        emis_paid: emisPaid,
        confidence,
        warning: warnings.join(" · "),
      };
    });
}

/** Validate edited review rows and convert them to atomic import items. */
export function scannedRowsToImportItems(rows: ScannedLedgerRow[]): {
  items: CustomerLoanImportItem[];
  errors: { rowId: string; message: string }[];
} {
  const items: CustomerLoanImportItem[] = [];
  const errors: { rowId: string; message: string }[] = [];

  for (const row of rows) {
    const cust = customerInput.safeParse({
      name: row.name,
      phone: row.phone,
      address: row.address,
      ...(row.page_ref.trim() ? { page_ref: row.page_ref.trim() } : {}),
      ...(row.alt_phone.trim() ? { alt_phone: row.alt_phone.trim() } : {}),
      ...(row.id_proof.trim() ? { id_proof: row.id_proof.trim() } : {}),
      ...(row.guarantor_name.trim() ? { guarantor_name: row.guarantor_name.trim() } : {}),
      ...(row.guarantor_phone.trim() ? { guarantor_phone: row.guarantor_phone.trim() } : {}),
      ...(row.notes.trim() ? { notes: row.notes.trim() } : {}),
    });
    if (!cust.success) {
      errors.push({
        rowId: row.id,
        message: row.name.trim() ? "A customer field is too long." : "Name is required.",
      });
      continue;
    }

    const hasLoan = Boolean(row.principal.trim());
    if (!hasLoan) {
      items.push({ customer: cust.data });
      continue;
    }

    const principal = parseLooseAmount(row.principal);
    if (principal === null || principal <= 0) {
      errors.push({ rowId: row.id, message: "Amount must be a positive number." });
      continue;
    }
    const annual_rate = parseLooseAmount(row.annual_rate);
    if (annual_rate === null || annual_rate < 0) {
      errors.push({ rowId: row.id, message: "Rate must be 0 or greater." });
      continue;
    }
    const months = parseLooseAmount(row.months);
    if (months === null || !Number.isInteger(months) || months <= 0) {
      errors.push({ rowId: row.id, message: "Months must be a whole number > 0." });
      continue;
    }
    const start_date = parseLooseDate(row.start_date);
    if (!start_date) {
      errors.push({ rowId: row.id, message: "Start date is required (YYYY-MM-DD or DD/MM/YYYY)." });
      continue;
    }
    const emis_paid = row.emis_paid.trim() ? parseLooseAmount(row.emis_paid) : 0;
    if (emis_paid === null || !Number.isInteger(emis_paid) || emis_paid < 0 || emis_paid > months) {
      errors.push({
        rowId: row.id,
        message: `EMIs paid must be a whole number between 0 and ${months}.`,
      });
      continue;
    }

    items.push({
      customer: cust.data,
      loan: { principal, annual_rate, months, start_date, emis_paid },
    });
  }

  return { items, errors };
}

/** Resize/compress a phone photo in-browser for fast upload over mobile data. */
export async function compressImageForScan(
  file: File,
  maxEdge = 1600,
  quality = 0.85,
): Promise<{ base64: string; mimeType: "image/jpeg"; previewUrl: string }> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please select a photo (JPG, PNG, or WebP).");
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error("Photo is too large (maximum 20 MB).");
  }
  const previewUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not load this image. Try a JPG or PNG photo."));
      el.src = previewUrl;
    });
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is unavailable.");
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    const comma = dataUrl.indexOf(",");
    return {
      base64: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
      mimeType: "image/jpeg",
      previewUrl,
    };
  } catch (err) {
    URL.revokeObjectURL(previewUrl);
    throw err;
  }
}
