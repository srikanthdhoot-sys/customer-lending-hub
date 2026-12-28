import { z } from "zod";
import {
  buildEmiRepayments,
  customerDuplicateKey,
  importedLoanSchema,
  loanDuplicateKey,
} from "./customer-import";
import {
  customerInput,
  emptyLedger,
  expenseInput,
  ledgerForFirm,
  loanInput,
  mergeLedgers,
  nextReceiptNumber,
  normalizeCustomerFields,
  normalizeLoanExtras,
  normalizePaymentExtras,
  paymentInput,
  validateLedger,
  type DeviceLedger,
} from "./device-schema";

const envelopeSchema = z.object({
  format: z.literal("rf-device-ledger"),
  version: z.literal(1),
  salt: z.string().min(1),
  iv: z.string().min(1),
  ciphertext: z.string().min(1),
});
type Envelope = z.infer<typeof envelopeSchema>;
const localSchema = z.object({
  format: z.literal("rf-device-ledger"),
  version: z.literal(2),
  ledger: z.unknown(),
});
export const LEGACY_PASSWORD_REQUIRED = "Convert your previous encrypted device ledger";

function decode(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}

async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("rameshwari-private-ledger", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("vault");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Device storage is unavailable"));
    request.onblocked = () => reject(new Error("Close other ledger tabs and try again"));
  });
}

async function readEnvelope(): Promise<unknown> {
  const db = await database();
  try {
    const value = await new Promise<unknown>((resolve, reject) => {
      const request = db.transaction("vault", "readonly").objectStore("vault").get("ledger");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error("Could not read device storage"));
    });
    return value;
  } finally {
    db.close();
  }
}

async function writeEnvelope(value: unknown): Promise<void> {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("vault", "readwrite");
      tx.objectStore("vault").put(value, "ledger");
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () =>
        reject(new Error("Could not save. Device storage may be full."));
    });
  } finally {
    db.close();
  }
}

async function derive(password: string, salt: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: decode(salt), iterations: 310000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function decrypt(envelope: Envelope, key: CryptoKey): Promise<DeviceLedger> {
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decode(envelope.iv) },
    key,
    decode(envelope.ciphertext),
  );
  return validateLedger(JSON.parse(new TextDecoder().decode(bytes)));
}

async function exclusive<T>(work: () => Promise<T>): Promise<T> {
  if (!navigator.locks) throw new Error("Use an up-to-date browser for safe device storage");
  return navigator.locks.request("rf-ledger-write", work);
}

function localLedger(value: unknown): DeviceLedger {
  if (value === undefined) return emptyLedger();
  if (envelopeSchema.safeParse(value).success) throw new Error(LEGACY_PASSWORD_REQUIRED);
  return validateLedger(localSchema.parse(value).ledger);
}

/** Only old encrypted records need a one-time conversion, never a new login. */
export async function convertLegacyLedger(password: string): Promise<void> {
  await exclusive(async () => {
    const value = await readEnvelope();
    const parsed = envelopeSchema.safeParse(value);
    if (!parsed.success) {
      localLedger(value);
      return;
    }
    let ledger: DeviceLedger;
    try {
      ledger = await decrypt(parsed.data, await derive(password, parsed.data.salt));
    } catch {
      throw new Error(
        "Incorrect previous password or damaged device records. Nothing was changed.",
      );
    }
    await writeEnvelope({ format: "rf-device-ledger", version: 2, ledger });
  });
}

export async function getLedger(): Promise<DeviceLedger> {
  return localLedger(await readEnvelope());
}

async function change(work: (ledger: DeviceLedger) => void): Promise<{ ok: true }> {
  return exclusive(async () => {
    const ledger = await getLedger();
    work(ledger);
    await writeEnvelope({ format: "rf-device-ledger", version: 2, ledger: validateLedger(ledger) });
    void navigator.storage?.persist?.().catch(() => false);
    return { ok: true };
  });
}

function checkFirm(ledger: DeviceLedger, firmId?: string) {
  if (ledger.firms.length && !ledger.firms.some((f) => f.id === firmId))
    throw new Error("Choose a firm before saving");
  if (!ledger.firms.length && firmId) throw new Error("Firm not found");
}

function firmOwnsLoan(ledger: DeviceLedger, loanId: string, firmId?: string) {
  return ledger.loans.some(
    (l) =>
      l.id === loanId &&
      (!ledger.firms.length ||
        ledger.customers.some((c) => c.id === l.customer_id && c.firm_id === firmId)),
  );
}

function resolveReceiptNo(
  ledger: DeviceLedger,
  firmId: string | undefined,
  paidOn: string,
  provided?: string | null,
): string {
  if (provided?.trim()) return provided.trim();
  const firm = firmId ? ledger.firms.find((f) => f.id === firmId) : ledger.firms[0];
  const firmPayments = firmId ? ledgerForFirm(ledger, firmId).repayments : ledger.repayments;
  return nextReceiptNumber(firm?.name ?? "RF", firmPayments, paidOn);
}

export async function addCustomer({
  data,
  firm_id,
}: {
  data: z.input<typeof customerInput>;
  firm_id?: string;
}) {
  const input = customerInput.parse(data);
  return change((ledger) => {
    checkFirm(ledger, firm_id);
    ledger.customers.push({
      ...normalizeCustomerFields(input),
      ...(firm_id ? { firm_id } : {}),
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
    });
  });
}

export async function addCustomers({
  rows,
  firm_id,
  skipDuplicates = true,
}: {
  rows: z.input<typeof customerInput>[];
  firm_id?: string;
  skipDuplicates?: boolean;
}): Promise<{ ok: true; added: number; skipped: number }> {
  const parsed = z.array(customerInput).min(1).max(5000).parse(rows);
  let added = 0;
  let skipped = 0;
  await change((ledger) => {
    checkFirm(ledger, firm_id);
    const seen = new Set(
      ledger.customers
        .filter((c) => !ledger.firms.length || c.firm_id === firm_id)
        .map(customerDuplicateKey),
    );
    const now = new Date().toISOString();
    for (const input of parsed) {
      const key = customerDuplicateKey(input);
      if (skipDuplicates && seen.has(key)) {
        skipped++;
        continue;
      }
      seen.add(key);
      ledger.customers.push({
        ...normalizeCustomerFields(input),
        ...(firm_id ? { firm_id } : {}),
        id: crypto.randomUUID(),
        created_at: now,
      });
      added++;
    }
  });
  return { ok: true, added, skipped };
}

export async function addCustomersAndLoans({
  items,
  firm_id,
  skipDuplicates = true,
}: {
  items: {
    customer: z.input<typeof customerInput>;
    loan?: z.input<typeof importedLoanSchema>;
  }[];
  firm_id?: string;
  skipDuplicates?: boolean;
}): Promise<{
  ok: true;
  customersAdded: number;
  loansAdded: number;
  repaymentsAdded: number;
  skipped: number;
}> {
  const parsed = z
    .array(z.object({ customer: customerInput, loan: importedLoanSchema.optional() }))
    .min(1)
    .max(5000)
    .parse(items);
  let customersAdded = 0;
  let loansAdded = 0;
  let repaymentsAdded = 0;
  let skipped = 0;

  await change((ledger) => {
    checkFirm(ledger, firm_id);
    const firmCustomers = ledger.customers.filter(
      (c) => !ledger.firms.length || c.firm_id === firm_id,
    );
    const customerIdByKey = new Map<string, string>();
    const customerKeyById = new Map<string, string>();
    for (const c of firmCustomers) {
      const ck = customerDuplicateKey(c);
      if (!customerIdByKey.has(ck)) customerIdByKey.set(ck, c.id);
      customerKeyById.set(c.id, ck);
    }
    const seenLoans = new Set<string>();
    for (const l of ledger.loans) {
      const ck = customerKeyById.get(l.customer_id);
      if (ck) seenLoans.add(loanDuplicateKey(ck, l));
    }

    const now = new Date().toISOString();
    for (const { customer, loan } of parsed) {
      const ck = customerDuplicateKey(customer);
      let customerId = customerIdByKey.get(ck);

      if (!loan) {
        if (skipDuplicates && customerId) {
          skipped++;
          continue;
        }
        customerId = crypto.randomUUID();
        ledger.customers.push({
          ...normalizeCustomerFields(customer),
          ...(firm_id ? { firm_id } : {}),
          id: customerId,
          created_at: now,
        });
        customerIdByKey.set(ck, customerId);
        customersAdded++;
        continue;
      }

      const lk = loanDuplicateKey(ck, loan);
      if (skipDuplicates && seenLoans.has(lk)) {
        skipped++;
        continue;
      }

      if (!customerId) {
        customerId = crypto.randomUUID();
        ledger.customers.push({
          ...normalizeCustomerFields(customer),
          ...(firm_id ? { firm_id } : {}),
          id: customerId,
          created_at: now,
        });
        customerIdByKey.set(ck, customerId);
        customersAdded++;
      }

      const loanId = crypto.randomUUID();
      ledger.loans.push({
        id: loanId,
        customer_id: customerId,
        principal: loan.principal,
        annual_rate: loan.annual_rate,
        months: loan.months,
        start_date: loan.start_date,
        page_ref: null,
        collateral_note: null,
        created_at: now,
      });
      seenLoans.add(lk);
      loansAdded++;

      for (const payment of buildEmiRepayments(loan)) {
        ledger.repayments.push({
          id: crypto.randomUUID(),
          loan_id: loanId,
          amount: payment.amount,
          paid_on: payment.paid_on,
          note: payment.note,
          payment_mode: null,
          receipt_no: null,
          late_fee: null,
          waiver: null,
          created_at: now,
        });
        repaymentsAdded++;
      }
    }
  });

  return { ok: true, customersAdded, loansAdded, repaymentsAdded, skipped };
}

export async function addLoan({
  data,
  firm_id,
  emis_paid = 0,
}: {
  data: z.input<typeof loanInput>;
  firm_id?: string;
  emis_paid?: number;
}): Promise<{ ok: true; loanId: string; repaymentsAdded: number }> {
  const input = loanInput.parse(data);
  const paidCount = z.number().int().min(0).parse(emis_paid);
  if (paidCount > input.months) {
    throw new Error(`EMIs paid (${paidCount}) cannot exceed total months (${input.months}).`);
  }
  const loanId = crypto.randomUUID();
  let repaymentsAdded = 0;
  await change((ledger) => {
    checkFirm(ledger, firm_id);
    if (
      !ledger.customers.some(
        (c) => c.id === input.customer_id && (!ledger.firms.length || c.firm_id === firm_id),
      )
    )
      throw new Error("Customer not found");
    const now = new Date().toISOString();
    ledger.loans.push({
      id: loanId,
      customer_id: input.customer_id,
      principal: input.principal,
      annual_rate: input.annual_rate,
      months: input.months,
      start_date: input.start_date,
      ...normalizeLoanExtras(input),
      created_at: now,
    });
    if (paidCount > 0) {
      for (const payment of buildEmiRepayments({ ...input, emis_paid: paidCount })) {
        ledger.repayments.push({
          id: crypto.randomUUID(),
          loan_id: loanId,
          amount: payment.amount,
          paid_on: payment.paid_on,
          note: payment.note.replace(/^Imported /, "Backdated "),
          payment_mode: null,
          receipt_no: resolveReceiptNo(ledger, firm_id, payment.paid_on),
          late_fee: null,
          waiver: null,
          created_at: now,
        });
        repaymentsAdded++;
      }
    }
  });
  return { ok: true, loanId, repaymentsAdded };
}

export async function updateLoan({
  id,
  data,
  firm_id,
}: {
  id: string;
  data: z.input<typeof loanInput>;
  firm_id?: string;
}): Promise<{ ok: true }> {
  const input = loanInput.parse(data);
  return change((ledger) => {
    checkFirm(ledger, firm_id);
    const idx = ledger.loans.findIndex((l) => l.id === id);
    if (idx === -1 || !firmOwnsLoan(ledger, id, firm_id)) throw new Error("Loan not found");
    const existing = ledger.loans[idx]!;
    ledger.loans[idx] = {
      ...existing,
      principal: input.principal,
      annual_rate: input.annual_rate,
      months: input.months,
      start_date: input.start_date,
      ...normalizeLoanExtras(input),
    };
  });
}

export async function addRepayment({
  data,
  firm_id,
}: {
  data: z.input<typeof paymentInput>;
  firm_id?: string;
}): Promise<{ ok: true; id: string; receipt_no: string }> {
  const input = paymentInput.parse(data);
  const id = crypto.randomUUID();
  let receiptNo = "";
  await change((ledger) => {
    checkFirm(ledger, firm_id);
    if (!firmOwnsLoan(ledger, input.loan_id, firm_id)) throw new Error("Loan not found");
    receiptNo = resolveReceiptNo(ledger, firm_id, input.paid_on, input.receipt_no);
    ledger.repayments.push({
      id,
      loan_id: input.loan_id,
      amount: input.amount,
      paid_on: input.paid_on,
      ...normalizePaymentExtras({ ...input, receipt_no: receiptNo }),
      created_at: new Date().toISOString(),
    });
  });
  return { ok: true, id, receipt_no: receiptNo };
}

export async function updateRepayment({
  id,
  data,
  firm_id,
}: {
  id: string;
  data: z.input<typeof paymentInput>;
  firm_id?: string;
}): Promise<{ ok: true }> {
  const input = paymentInput.parse(data);
  return change((ledger) => {
    checkFirm(ledger, firm_id);
    const idx = ledger.repayments.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error("Payment not found");
    const existing = ledger.repayments[idx]!;
    if (!firmOwnsLoan(ledger, existing.loan_id, firm_id)) throw new Error("Payment not found");
    ledger.repayments[idx] = {
      ...existing,
      amount: input.amount,
      paid_on: input.paid_on,
      ...normalizePaymentExtras({
        ...input,
        receipt_no: input.receipt_no ?? existing.receipt_no ?? null,
      }),
    };
  });
}

export async function updateCustomer({
  id,
  data,
  firm_id,
}: {
  id: string;
  data: z.input<typeof customerInput>;
  firm_id?: string;
}): Promise<{ ok: true }> {
  const input = customerInput.parse(data);
  return change((ledger) => {
    checkFirm(ledger, firm_id);
    const idx = ledger.customers.findIndex(
      (c) => c.id === id && (!ledger.firms.length || c.firm_id === firm_id),
    );
    if (idx === -1) throw new Error("Customer not found");
    const existing = ledger.customers[idx]!;
    ledger.customers[idx] = {
      ...existing,
      ...normalizeCustomerFields(input),
    };
  });
}

export async function deleteRepayment({
  id,
  firm_id,
}: {
  id: string;
  firm_id?: string;
}): Promise<{ ok: true }> {
  return change((ledger) => {
    checkFirm(ledger, firm_id);
    const idx = ledger.repayments.findIndex((p) => {
      if (p.id !== id) return false;
      return !ledger.firms.length || firmOwnsLoan(ledger, p.loan_id, firm_id);
    });
    if (idx === -1) throw new Error("Payment not found");
    ledger.repayments.splice(idx, 1);
  });
}

export async function deleteLoan({
  id,
  firm_id,
}: {
  id: string;
  firm_id?: string;
}): Promise<{ ok: true }> {
  return change((ledger) => {
    checkFirm(ledger, firm_id);
    const idx = ledger.loans.findIndex(
      (l) => l.id === id && (!ledger.firms.length || firmOwnsLoan(ledger, id, firm_id)),
    );
    if (idx === -1) throw new Error("Loan not found");
    ledger.loans.splice(idx, 1);
    ledger.repayments = ledger.repayments.filter((p) => p.loan_id !== id);
  });
}

export async function deleteCustomer({
  id,
  firm_id,
}: {
  id: string;
  firm_id?: string;
}): Promise<{ ok: true }> {
  return change((ledger) => {
    checkFirm(ledger, firm_id);
    const idx = ledger.customers.findIndex(
      (c) => c.id === id && (!ledger.firms.length || c.firm_id === firm_id),
    );
    if (idx === -1) throw new Error("Customer not found");
    const loanIds = new Set(ledger.loans.filter((l) => l.customer_id === id).map((l) => l.id));
    ledger.customers.splice(idx, 1);
    ledger.loans = ledger.loans.filter((l) => l.customer_id !== id);
    ledger.repayments = ledger.repayments.filter((p) => !loanIds.has(p.loan_id));
  });
}

export async function addExpense({
  data,
  firm_id,
}: {
  data: z.input<typeof expenseInput>;
  firm_id: string;
}): Promise<{ ok: true; id: string }> {
  const input = expenseInput.parse(data);
  const id = crypto.randomUUID();
  await change((ledger) => {
    checkFirm(ledger, firm_id);
    ledger.expenses.push({
      id,
      firm_id,
      amount: input.amount,
      spent_on: input.spent_on,
      category: input.category,
      payment_mode: input.payment_mode ?? null,
      note: input.note || null,
      created_at: new Date().toISOString(),
    });
  });
  return { ok: true, id };
}

export async function deleteExpense({
  id,
  firm_id,
}: {
  id: string;
  firm_id: string;
}): Promise<{ ok: true }> {
  return change((ledger) => {
    checkFirm(ledger, firm_id);
    const idx = ledger.expenses.findIndex((e) => e.id === id && e.firm_id === firm_id);
    if (idx === -1) throw new Error("Expense not found");
    ledger.expenses.splice(idx, 1);
  });
}

export async function setFirmOpeningCash({
  firm_id,
  amount,
}: {
  firm_id: string;
  amount: number | null;
}): Promise<{ ok: true }> {
  const parsed = z.number().finite().min(0).max(1_000_000_000_000).nullable().parse(amount);
  return change((ledger) => {
    const firm = ledger.firms.find((f) => f.id === firm_id);
    if (!firm) throw new Error("Firm not found");
    firm.opening_cash = parsed;
  });
}

export async function backupBlob(): Promise<Blob> {
  return new Blob(
    [JSON.stringify({ format: "rf-device-ledger", version: 2, ledger: await getLedger() })],
    { type: "application/json" },
  );
}

export async function restoreBackup(file: File, password = ""): Promise<void> {
  if (file.size > 20 * 1024 * 1024) throw new Error("Backup is too large (maximum 20 MB)");
  const value: unknown = JSON.parse(await file.text());
  const legacy = envelopeSchema.safeParse(value);
  let incoming: DeviceLedger;
  if (legacy.success) {
    try {
      incoming = await decrypt(legacy.data, await derive(password, legacy.data.salt));
    } catch {
      throw new Error("Wrong backup password or damaged backup");
    }
  } else incoming = localLedger(value);
  await change((ledger) => {
    if (ledger.firms.length && !incoming.firms.length && incoming.customers.length)
      throw new Error(
        "This old backup has no firms. Keep it safe; it cannot be assigned automatically.",
      );
    Object.assign(ledger, mergeLedgers(ledger, incoming));
  });
}

export async function setupFirms(
  names: string[],
  existingIndex: number,
): Promise<{ ok: true; firmId: string }> {
  const input = z.array(z.string().trim().min(1).max(200)).length(3).parse(names);
  if (new Set(input.map((n) => n.toLowerCase())).size !== 3)
    throw new Error("Use three different firm names");
  if (!Number.isInteger(existingIndex) || existingIndex < 0 || existingIndex > 2)
    throw new Error("Choose the firm for existing records");
  let firmId = "";
  await change((ledger) => {
    if (ledger.firms.length) throw new Error("Firms are already set up");
    ledger.firms = input.map((name) => ({ id: crypto.randomUUID(), name, opening_cash: null }));
    const target = ledger.firms[existingIndex];
    if (!target) throw new Error("Choose the firm for existing records");
    firmId = target.id;
    ledger.customers = ledger.customers.map((c) => ({ ...c, firm_id: target.id }));
  });
  return { ok: true, firmId };
}
