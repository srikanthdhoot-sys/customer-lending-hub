import { z } from "zod";

const id = z.string().uuid();
const date = z.iso.date();
const contact = z.string().trim().max(300).nullable();
const optStr = (max: number) => z.string().trim().max(max).optional();
const optNullable = (max: number) => z.string().trim().max(max).nullable().optional();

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
});
export const paymentInput = z.object({
  loan_id: id,
  amount: z.number().finite().positive(),
  paid_on: date,
  note: z.string().trim().max(300),
});
export const firmSchema = z.object({ id, name: z.string().trim().min(1).max(200) });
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
  loans: z.array(loanInput.extend({ id, created_at: z.string() })),
  repayments: z.array(
    paymentInput.omit({ note: true }).extend({ id, note: contact, created_at: z.string() }),
  ),
});
export type DeviceLedger = z.infer<typeof ledgerSchema>;
export const emptyLedger = (): DeviceLedger => ({
  firms: [],
  customers: [],
  loans: [],
  repayments: [],
});

export function validateLedger(value: unknown): DeviceLedger {
  const ledger = ledgerSchema.parse(value);
  for (const rows of [ledger.firms, ledger.customers, ledger.loans, ledger.repayments]) {
    if (new Set(rows.map((r) => r.id)).size !== rows.length)
      throw new Error("Duplicate records in backup");
  }
  if (ledger.firms.length) {
    const firms = new Set(ledger.firms.map((f) => f.id));
    if (ledger.customers.some((c) => !c.firm_id || !firms.has(c.firm_id)))
      throw new Error("Customer has no matching firm");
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
  });
}
/** A firm's complete book: repayments follow its loans, never another firm's. */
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
  };
}
