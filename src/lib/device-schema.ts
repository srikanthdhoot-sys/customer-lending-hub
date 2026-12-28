import { z } from "zod";

const id = z.string().uuid();
const date = z.iso.date();
const contact = z.string().trim().max(300).nullable();
const optStr = (max: number) => z.string().trim().max(max).optional();
const optNullable = (max: number) => z.string().trim().max(max).nullable().optional();

export const PAYMENT_MODES = ["cash", "upi", "bank"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];
export const PAYMENT_MODE_LABELS: Record<PaymentMode, string> = {
  cash: "Cash",
  upi: "UPI",
  bank: "Bank",
};

export const EXPENSE_CATEGORIES = [
  "Office",
  "Fuel / Travel",
  "Salary",
  "Phone / Net",
  "Commission",
  "Other",
] as const;

const paymentModeSchema = z.enum(PAYMENT_MODES);
const optNonNegNum = z.number().finite().min(0).max(1_000_000_000_000).nullable().optional();

export const customerInput = z.object({
  name: z.string().trim().min(1).max(200),
  phone: z.string().trim().max(300),
  address: z.string().trim().max(300),
  page_ref: optStr(100),
  alt_phone: optStr(100),
  id_proof: optStr(200),
  guarantor_name: optStr(200),
  guarantor_phone: optStr(100),
  notes: optStr(500),
});

export function normalizeCustomerFields(input: z.output<typeof customerInput>) {
  return {
    name: input.name,
    phone: input.phone || null,
    address: input.address || null,
    page_ref: input.page_ref || null,
    alt_phone: input.alt_phone || null,
    id_proof: input.id_proof || null,
    guarantor_name: input.guarantor_name || null,
    guarantor_phone: input.guarantor_phone || null,
    notes: input.notes || null,
  };
}

export const loanInput = z.object({
  customer_id: id,
  principal: z.number().finite().positive(),
  annual_rate: z.number().finite().min(0),
  months: z.number().int().positive(),
  start_date: date,
  page_ref: optStr(100),
  collateral_note: optStr(300),
});

export function normalizeLoanExtras(input: {
  page_ref?: string | null | undefined;
  collateral_note?: string | null | undefined;
}) {
  return {
    page_ref: input.page_ref?.trim() || null,
    collateral_note: input.collateral_note?.trim() || null,
  };
}

export const paymentInput = z.object({
  loan_id: id,
  amount: z.number().finite().positive(),
  paid_on: date,
  note: z.string().trim().max(300),
  payment_mode: paymentModeSchema.nullable().optional(),
  receipt_no: optStr(64),
  late_fee: optNonNegNum,
  waiver: optNonNegNum,
});

export function normalizePaymentExtras(input: {
  note?: string | null | undefined;
  payment_mode?: PaymentMode | null | undefined;
  receipt_no?: string | null | undefined;
  late_fee?: number | null | undefined;
  waiver?: number | null | undefined;
}) {
  const lateFee = Number(input.late_fee ?? 0);
  const waiver = Number(input.waiver ?? 0);
  return {
    note: input.note?.trim() || null,
    payment_mode: input.payment_mode ?? null,
    receipt_no: input.receipt_no?.trim() || null,
    late_fee: Number.isFinite(lateFee) && lateFee > 0 ? lateFee : null,
    waiver: Number.isFinite(waiver) && waiver > 0 ? waiver : null,
  };
}

/** Total credit applied toward a loan's balance (cash amount + settlement waiver). */
export function repaymentCredit(p: { amount: number; waiver?: number | null | undefined }): number {
  return Number(p.amount) + Math.max(0, Number(p.waiver ?? 0));
}

export const expenseInput = z.object({
  amount: z.number().finite().positive().max(1_000_000_000_000),
  spent_on: date,
  category: z.string().trim().min(1).max(64),
  payment_mode: paymentModeSchema.nullable().optional(),
  note: z.string().trim().max(300),
});

export const firmSchema = z.object({
  id,
  name: z.string().trim().min(1).max(200),
  opening_cash: optNonNegNum,
});

export const ledgerSchema = z.object({
  firms: z.array(firmSchema).default([]),
  customers: z.array(
    z.object({
      id,
      firm_id: id.optional(),
      name: z.string().min(1).max(200),
      phone: contact,
      address: contact,
      page_ref: optNullable(100),
      alt_phone: optNullable(100),
      id_proof: optNullable(200),
      guarantor_name: optNullable(200),
      guarantor_phone: optNullable(100),
      notes: optNullable(500),
      created_at: z.string(),
    }),
  ),
  loans: z.array(
    loanInput.omit({ page_ref: true, collateral_note: true }).extend({
      id,
      page_ref: optNullable(100),
      collateral_note: optNullable(300),
      created_at: z.string(),
    }),
  ),
  repayments: z.array(
    paymentInput.omit({ note: true, receipt_no: true }).extend({
      id,
      note: contact,
      receipt_no: optNullable(64),
      created_at: z.string(),
    }),
  ),
  expenses: z
    .array(
      expenseInput.omit({ note: true }).extend({
        id,
        firm_id: id,
        note: contact,
        created_at: z.string(),
      }),
    )
    .default([]),
});

export type DeviceLedger = z.infer<typeof ledgerSchema>;
export const emptyLedger = (): DeviceLedger => ({
  firms: [],
  customers: [],
  loans: [],
  repayments: [],
  expenses: [],
});

/** Generate next sequential receipt number for a firm and year (e.g., RF-2026-0001). */
export function nextReceiptNumber(
  firmName: string,
  repayments: { receipt_no?: string | null | undefined }[],
  paidOn: string,
): string {
  const rawPrefix = firmName
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
  const prefix = rawPrefix || "RF";
  const year = /^\d{4}/.test(paidOn) ? paidOn.slice(0, 4) : String(new Date().getFullYear());
  const head = `${prefix}-${year}-`;
  let maxSeq = 0;
  for (const r of repayments) {
    const rn = r.receipt_no?.trim().toUpperCase() ?? "";
    if (!rn.startsWith(head)) continue;
    const seq = Number(rn.slice(head.length));
    if (Number.isInteger(seq) && seq > maxSeq) maxSeq = seq;
  }
  return `${head}${String(maxSeq + 1).padStart(4, "0")}`;
}

export function validateLedger(value: unknown): DeviceLedger {
  const ledger = ledgerSchema.parse(value);
  for (const rows of [
    ledger.firms,
    ledger.customers,
    ledger.loans,
    ledger.repayments,
    ledger.expenses,
  ]) {
    if (new Set(rows.map((r) => r.id)).size !== rows.length)
      throw new Error("Duplicate records in backup");
  }
  if (ledger.firms.length) {
    const firms = new Set(ledger.firms.map((f) => f.id));
    if (ledger.customers.some((c) => !c.firm_id || !firms.has(c.firm_id)))
      throw new Error("Customer has no matching firm");
    if (ledger.expenses.some((e) => !firms.has(e.firm_id)))
      throw new Error("Expense has no matching firm");
  }
  const customers = new Set(ledger.customers.map((c) => c.id));
  const loans = new Set(ledger.loans.map((l) => l.id));
  if (
    ledger.loans.some((l) => !customers.has(l.customer_id)) ||
    ledger.repayments.some((p) => !loans.has(p.loan_id))
  )
    throw new Error("Backup has missing linked records");
  return ledger;
}

/** Add missing records only; never overwrite an existing or settled record. */
export function mergeLedgers(current: DeviceLedger, incoming: DeviceLedger): DeviceLedger {
  function merge<T extends { id: string }>(a: T[], b: T[]): T[] {
    const byId = new Map(a.map((row) => [row.id, row]));
    for (const row of b) {
      const existing = byId.get(row.id);
      if (existing && JSON.stringify(existing) !== JSON.stringify(row))
        throw new Error("Backup conflicts with existing records. Nothing was changed.");
      if (!existing) byId.set(row.id, row);
    }
    return [...byId.values()];
  }
  return validateLedger({
    firms: merge(current.firms, incoming.firms),
    customers: merge(current.customers, incoming.customers),
    loans: merge(current.loans, incoming.loans),
    repayments: merge(current.repayments, incoming.repayments),
    expenses: merge(current.expenses, incoming.expenses),
  });
}

/** A firm's complete book: repayments & expenses follow its firm, never another firm's. */
export function ledgerForFirm(ledger: DeviceLedger, firmId: string): DeviceLedger {
  const customers = ledger.customers.filter((c) => c.firm_id === firmId);
  const ids = new Set(customers.map((c) => c.id));
  const loans = ledger.loans.filter((l) => ids.has(l.customer_id));
  const loanIds = new Set(loans.map((l) => l.id));
  return {
    firms: ledger.firms,
    customers,
    loans,
    repayments: ledger.repayments.filter((p) => loanIds.has(p.loan_id)),
    expenses: (ledger.expenses ?? []).filter((e) => e.firm_id === firmId),
  };
}
