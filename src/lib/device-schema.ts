import { z } from "zod";

const id = z.string().uuid();
const date = z.iso.date();
const contact = z.string().trim().max(300).nullable();
export const customerInput = z.object({ name: z.string().trim().min(1).max(200), phone: z.string().trim().max(300), address: z.string().trim().max(300) });
export const loanInput = z.object({ customer_id: id, principal: z.number().finite().positive(), annual_rate: z.number().finite().min(0), months: z.number().int().positive(), start_date: date });
export const paymentInput = z.object({ loan_id: id, amount: z.number().finite().positive(), paid_on: date, note: z.string().trim().max(300) });
export const ledgerSchema = z.object({
  customers: z.array(z.object({ id, name: z.string().min(1).max(200), phone: contact, address: contact, created_at: z.string() })),
  loans: z.array(loanInput.extend({ id, created_at: z.string() })),
  repayments: z.array(paymentInput.omit({ note: true }).extend({ id, note: contact, created_at: z.string() })),
});
export type DeviceLedger = z.infer<typeof ledgerSchema>;
export const emptyLedger = (): DeviceLedger => ({ customers: [], loans: [], repayments: [] });

export function validateLedger(value: unknown): DeviceLedger {
  const ledger = ledgerSchema.parse(value);
  for (const rows of [ledger.customers, ledger.loans, ledger.repayments]) {
    if (new Set(rows.map((r) => r.id)).size !== rows.length) throw new Error("Duplicate records in backup");
  }
  const customers = new Set(ledger.customers.map((c) => c.id));
  const loans = new Set(ledger.loans.map((l) => l.id));
  if (ledger.loans.some((l) => !customers.has(l.customer_id)) || ledger.repayments.some((p) => !loans.has(p.loan_id))) throw new Error("Backup has missing linked records");
  return ledger;
}

/** Add missing records only; never overwrite an existing or settled record. */
export function mergeLedgers(current: DeviceLedger, incoming: DeviceLedger): DeviceLedger {
  function merge<T extends { id: string }>(a: T[], b: T[]): T[] {
    const byId = new Map(a.map((row) => [row.id, row]));
    for (const row of b) {
      const existing = byId.get(row.id);
      if (existing && JSON.stringify(existing) !== JSON.stringify(row)) throw new Error("Backup conflicts with existing records. Nothing was changed.");
      if (!existing) byId.set(row.id, row);
    }
    return [...byId.values()];
  }
  return validateLedger({ customers: merge(current.customers, incoming.customers), loans: merge(current.loans, incoming.loans), repayments: merge(current.repayments, incoming.repayments) });
}