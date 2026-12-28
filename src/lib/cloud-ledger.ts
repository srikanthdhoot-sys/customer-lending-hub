import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from "firebase/firestore";
import { z } from "zod";
import {
  buildEmiRepayments,
  customerDuplicateKey,
  importedLoanSchema,
  loanDuplicateKey,
} from "./customer-import";
import {
  customerInput,
  loanInput,
  mergeLedgers,
  normalizeCustomerFields,
  paymentInput,
  validateLedger,
  type DeviceLedger,
} from "./device-schema";
import { getFirebaseDb, handleFirestoreError, OperationType } from "./firebase";

const BATCH_LIMIT = 400;

type BatchOp = {
  collectionName: "firms" | "customers" | "loans" | "repayments";
  id: string;
  data: DocumentData;
};

async function commitBatches(ops: BatchOp[]): Promise<void> {
  if (!ops.length) return;
  const db = getFirebaseDb();
  for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
    const chunk = ops.slice(i, i + BATCH_LIMIT);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.set(doc(db, op.collectionName, op.id), op.data);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, chunk[0]?.collectionName ?? null);
    }
  }
}

export async function getCloudLedger(uid: string): Promise<DeviceLedger> {
  const db = getFirebaseDb();
  const q = (col: string) => query(collection(db, col), where("ownerId", "==", uid));
  const [firmsSnap, customersSnap, loansSnap, repaymentsSnap] = await Promise.all([
    getDocs(q("firms")).catch((err) => handleFirestoreError(err, OperationType.LIST, "firms")),
    getDocs(q("customers")).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, "customers"),
    ),
    getDocs(q("loans")).catch((err) => handleFirestoreError(err, OperationType.LIST, "loans")),
    getDocs(q("repayments")).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, "repayments"),
    ),
  ]);

  const firms = firmsSnap.docs
    .map((d) => ({ id: d.id, name: String(d.data()["name"] ?? "") }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const customers = customersSnap.docs
    .map((d) => {
      const data = d.data();
      const opt = (key: string) => (typeof data[key] === "string" ? data[key] : null);
      return {
        id: d.id,
        ...(typeof data["firm_id"] === "string" ? { firm_id: data["firm_id"] } : {}),
        name: String(data["name"] ?? ""),
        phone: opt("phone"),
        address: opt("address"),
        page_ref: opt("page_ref"),
        alt_phone: opt("alt_phone"),
        id_proof: opt("id_proof"),
        guarantor_name: opt("guarantor_name"),
        guarantor_phone: opt("guarantor_phone"),
        notes: opt("notes"),
        created_at: String(data["created_at"] ?? ""),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const loans = loansSnap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      customer_id: String(data["customer_id"] ?? ""),
      principal: Number(data["principal"]),
      annual_rate: Number(data["annual_rate"]),
      months: Number(data["months"]),
      start_date: String(data["start_date"] ?? ""),
      created_at: String(data["created_at"] ?? ""),
    };
  });

  const repayments = repaymentsSnap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      loan_id: String(data["loan_id"] ?? ""),
      amount: Number(data["amount"]),
      paid_on: String(data["paid_on"] ?? ""),
      note: typeof data["note"] === "string" ? data["note"] : null,
      created_at: String(data["created_at"] ?? ""),
    };
  });

  return validateLedger({ firms, customers, loans, repayments });
}

export async function setupCloudFirms(
  uid: string,
  names: string[],
  existingIndex: number,
): Promise<{ ok: true; firmId: string }> {
  const input = z.array(z.string().trim().min(1).max(200)).length(3).parse(names);
  if (new Set(input.map((n) => n.toLowerCase())).size !== 3) {
    throw new Error("Use three different firm names");
  }
  if (!Number.isInteger(existingIndex) || existingIndex < 0 || existingIndex > 2) {
    throw new Error("Choose the firm for existing records");
  }
  const current = await getCloudLedger(uid);
  if (current.firms.length) throw new Error("Firms are already set up");
  const now = new Date().toISOString();
  const firmOps: BatchOp[] = input.map((name) => ({
    collectionName: "firms",
    id: crypto.randomUUID(),
    data: { ownerId: uid, name, created_at: now },
  }));
  await commitBatches(firmOps);
  const firmId = firmOps[existingIndex]?.id ?? firmOps[0]!.id;
  return { ok: true, firmId };
}

export async function addCloudCustomer(
  uid: string,
  { data, firm_id }: { data: z.input<typeof customerInput>; firm_id?: string },
): Promise<{ ok: true }> {
  const input = customerInput.parse(data);
  if (!firm_id) throw new Error("Choose a firm before saving");
  const id = crypto.randomUUID();
  const db = getFirebaseDb();
  try {
    await setDoc(doc(db, "customers", id), {
      ownerId: uid,
      firm_id,
      ...normalizeCustomerFields(input),
      created_at: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `customers/${id}`);
  }
  return { ok: true };
}

export async function addCloudLoan(
  uid: string,
  {
    data,
    firm_id,
    emis_paid = 0,
  }: { data: z.input<typeof loanInput>; firm_id?: string; emis_paid?: number },
): Promise<{ ok: true; loanId: string; repaymentsAdded: number }> {
  const input = loanInput.parse(data);
  const paidCount = z.number().int().min(0).parse(emis_paid);
  if (paidCount > input.months) {
    throw new Error(`EMIs paid (${paidCount}) cannot exceed total months (${input.months}).`);
  }
  if (!firm_id) throw new Error("Choose a firm before saving");
  const current = await getCloudLedger(uid);
  if (!current.customers.some((c) => c.id === input.customer_id && c.firm_id === firm_id)) {
    throw new Error("Customer not found");
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const db = getFirebaseDb();
  try {
    await setDoc(doc(db, "loans", id), {
      ownerId: uid,
      customer_id: input.customer_id,
      principal: input.principal,
      annual_rate: input.annual_rate,
      months: input.months,
      start_date: input.start_date,
      created_at: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `loans/${id}`);
  }
  let repaymentsAdded = 0;
  if (paidCount > 0) {
    const repaymentOps: BatchOp[] = buildEmiRepayments({ ...input, emis_paid: paidCount }).map(
      (payment) => ({
        collectionName: "repayments",
        id: crypto.randomUUID(),
        data: {
          ownerId: uid,
          loan_id: id,
          amount: payment.amount,
          paid_on: payment.paid_on,
          note: payment.note.replace(/^Imported /, "Backdated "),
          created_at: now,
        },
      }),
    );
    await commitBatches(repaymentOps);
    repaymentsAdded = repaymentOps.length;
  }
  return { ok: true, loanId: id, repaymentsAdded };
}

export async function addCloudRepayment(
  uid: string,
  { data, firm_id }: { data: z.input<typeof paymentInput>; firm_id?: string },
): Promise<{ ok: true; id: string }> {
  const input = paymentInput.parse(data);
  if (!firm_id) throw new Error("Choose a firm before saving");
  const current = await getCloudLedger(uid);
  const ownsLoan = current.loans.some(
    (l) =>
      l.id === input.loan_id &&
      current.customers.some((c) => c.id === l.customer_id && c.firm_id === firm_id),
  );
  if (!ownsLoan) throw new Error("Loan not found");
  const id = crypto.randomUUID();
  const db = getFirebaseDb();
  try {
    await setDoc(doc(db, "repayments", id), {
      ownerId: uid,
      loan_id: input.loan_id,
      amount: input.amount,
      paid_on: input.paid_on,
      note: input.note || null,
      created_at: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `repayments/${id}`);
  }
  return { ok: true, id };
}

async function deleteBatches(
  collectionName: "customers" | "loans" | "repayments",
  ids: string[],
): Promise<void> {
  if (!ids.length) return;
  const db = getFirebaseDb();
  for (let i = 0; i < ids.length; i += BATCH_LIMIT) {
    const chunk = ids.slice(i, i + BATCH_LIMIT);
    const batch = writeBatch(db);
    for (const id of chunk) {
      batch.delete(doc(db, collectionName, id));
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${collectionName}/${chunk[0] ?? ""}`);
    }
  }
}

export async function updateCloudCustomer(
  uid: string,
  { id, data, firm_id }: { id: string; data: z.input<typeof customerInput>; firm_id?: string },
): Promise<{ ok: true }> {
  const input = customerInput.parse(data);
  if (!firm_id) throw new Error("Choose a firm before saving");
  const current = await getCloudLedger(uid);
  if (!current.customers.some((c) => c.id === id && c.firm_id === firm_id)) {
    throw new Error("Customer not found");
  }
  const db = getFirebaseDb();
  try {
    await updateDoc(doc(db, "customers", id), normalizeCustomerFields(input));
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `customers/${id}`);
  }
  return { ok: true };
}

export async function deleteCloudRepayment(
  uid: string,
  { id, firm_id }: { id: string; firm_id?: string },
): Promise<{ ok: true }> {
  if (!firm_id) throw new Error("Choose a firm before deleting");
  const current = await getCloudLedger(uid);
  const payment = current.repayments.find((p) => p.id === id);
  if (!payment) throw new Error("Payment not found");
  const loan = current.loans.find((l) => l.id === payment.loan_id);
  const ownsFirm = Boolean(
    loan && current.customers.some((c) => c.id === loan.customer_id && c.firm_id === firm_id),
  );
  if (!ownsFirm) throw new Error("Payment not found");
  const db = getFirebaseDb();
  try {
    await deleteDoc(doc(db, "repayments", id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `repayments/${id}`);
  }
  return { ok: true };
}

export async function deleteCloudLoan(
  uid: string,
  { id, firm_id }: { id: string; firm_id?: string },
): Promise<{ ok: true }> {
  if (!firm_id) throw new Error("Choose a firm before deleting");
  const current = await getCloudLedger(uid);
  const ownsLoan = current.loans.some(
    (l) =>
      l.id === id && current.customers.some((c) => c.id === l.customer_id && c.firm_id === firm_id),
  );
  if (!ownsLoan) throw new Error("Loan not found");
  // Delete child repayments before parent loan.
  const repaymentIds = current.repayments.filter((p) => p.loan_id === id).map((p) => p.id);
  await deleteBatches("repayments", repaymentIds);
  const db = getFirebaseDb();
  try {
    await deleteDoc(doc(db, "loans", id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `loans/${id}`);
  }
  return { ok: true };
}

export async function deleteCloudCustomer(
  uid: string,
  { id, firm_id }: { id: string; firm_id?: string },
): Promise<{ ok: true }> {
  if (!firm_id) throw new Error("Choose a firm before deleting");
  const current = await getCloudLedger(uid);
  if (!current.customers.some((c) => c.id === id && c.firm_id === firm_id)) {
    throw new Error("Customer not found");
  }
  // Delete child repayments -> loans -> customer to avoid orphans.
  const loanIds = current.loans.filter((l) => l.customer_id === id).map((l) => l.id);
  const loanIdSet = new Set(loanIds);
  const repaymentIds = current.repayments.filter((p) => loanIdSet.has(p.loan_id)).map((p) => p.id);
  await deleteBatches("repayments", repaymentIds);
  await deleteBatches("loans", loanIds);
  const db = getFirebaseDb();
  try {
    await deleteDoc(doc(db, "customers", id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `customers/${id}`);
  }
  return { ok: true };
}

export async function addCloudCustomersAndLoans(
  uid: string,
  {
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
  },
): Promise<{
  ok: true;
  customersAdded: number;
  loansAdded: number;
  repaymentsAdded: number;
  skipped: number;
}> {
  if (!firm_id) throw new Error("Choose a firm before saving");
  const parsed = z
    .array(z.object({ customer: customerInput, loan: importedLoanSchema.optional() }))
    .min(1)
    .max(5000)
    .parse(items);
  const current = await getCloudLedger(uid);
  if (!current.firms.some((f) => f.id === firm_id)) throw new Error("Choose a firm before saving");

  const firmCustomers = current.customers.filter((c) => c.firm_id === firm_id);
  const customerIdByKey = new Map<string, string>();
  const customerKeyById = new Map<string, string>();
  for (const c of firmCustomers) {
    const ck = customerDuplicateKey(c);
    if (!customerIdByKey.has(ck)) customerIdByKey.set(ck, c.id);
    customerKeyById.set(c.id, ck);
  }
  const seenLoans = new Set<string>();
  for (const l of current.loans) {
    const ck = customerKeyById.get(l.customer_id);
    if (ck) seenLoans.add(loanDuplicateKey(ck, l));
  }

  const customerOps: BatchOp[] = [];
  const loanOps: BatchOp[] = [];
  const repaymentOps: BatchOp[] = [];
  let skipped = 0;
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
      customerOps.push({
        collectionName: "customers",
        id: customerId,
        data: {
          ownerId: uid,
          firm_id,
          ...normalizeCustomerFields(customer),
          created_at: now,
        },
      });
      customerIdByKey.set(ck, customerId);
      continue;
    }

    const lk = loanDuplicateKey(ck, loan);
    if (skipDuplicates && seenLoans.has(lk)) {
      skipped++;
      continue;
    }

    if (!customerId) {
      customerId = crypto.randomUUID();
      customerOps.push({
        collectionName: "customers",
        id: customerId,
        data: {
          ownerId: uid,
          firm_id,
          ...normalizeCustomerFields(customer),
          created_at: now,
        },
      });
      customerIdByKey.set(ck, customerId);
    }

    const loanId = crypto.randomUUID();
    loanOps.push({
      collectionName: "loans",
      id: loanId,
      data: {
        ownerId: uid,
        customer_id: customerId,
        principal: loan.principal,
        annual_rate: loan.annual_rate,
        months: loan.months,
        start_date: loan.start_date,
        created_at: now,
      },
    });
    seenLoans.add(lk);

    for (const payment of buildEmiRepayments(loan)) {
      repaymentOps.push({
        collectionName: "repayments",
        id: crypto.randomUUID(),
        data: {
          ownerId: uid,
          loan_id: loanId,
          amount: payment.amount,
          paid_on: payment.paid_on,
          note: payment.note,
          created_at: now,
        },
      });
    }
  }

  // Commit in parent-before-child order so Firestore rules pass even across >400-op batches.
  await commitBatches(customerOps);
  await commitBatches(loanOps);
  await commitBatches(repaymentOps);

  return {
    ok: true,
    customersAdded: customerOps.length,
    loansAdded: loanOps.length,
    repaymentsAdded: repaymentOps.length,
    skipped,
  };
}

/** Merge a validated ledger (local IndexedDB or restored backup) into Firestore without overwriting existing IDs. */
export async function mergeLedgerIntoCloud(
  uid: string,
  incoming: DeviceLedger,
): Promise<{
  firmsAdded: number;
  customersAdded: number;
  loansAdded: number;
  repaymentsAdded: number;
}> {
  const current = await getCloudLedger(uid);
  if (incoming.customers.some((c) => !c.firm_id)) {
    throw new Error(
      "This backup has customers without a firm. Set up firms on your device first, then sync to cloud.",
    );
  }
  const merged = mergeLedgers(current, incoming);
  const existingFirms = new Set(current.firms.map((f) => f.id));
  const existingCustomers = new Set(current.customers.map((c) => c.id));
  const existingLoans = new Set(current.loans.map((l) => l.id));
  const existingRepayments = new Set(current.repayments.map((p) => p.id));
  const now = new Date().toISOString();

  const firmOps: BatchOp[] = merged.firms
    .filter((f) => !existingFirms.has(f.id))
    .map((f) => ({
      collectionName: "firms",
      id: f.id,
      data: { ownerId: uid, name: f.name, created_at: now },
    }));
  const customerOps: BatchOp[] = merged.customers
    .filter((c) => !existingCustomers.has(c.id))
    .map((c) => ({
      collectionName: "customers",
      id: c.id,
      data: {
        ownerId: uid,
        firm_id: c.firm_id ?? "",
        name: c.name,
        phone: c.phone ?? null,
        address: c.address ?? null,
        page_ref: c.page_ref ?? null,
        alt_phone: c.alt_phone ?? null,
        id_proof: c.id_proof ?? null,
        guarantor_name: c.guarantor_name ?? null,
        guarantor_phone: c.guarantor_phone ?? null,
        notes: c.notes ?? null,
        created_at: c.created_at || now,
      },
    }));
  const loanOps: BatchOp[] = merged.loans
    .filter((l) => !existingLoans.has(l.id))
    .map((l) => ({
      collectionName: "loans",
      id: l.id,
      data: {
        ownerId: uid,
        customer_id: l.customer_id,
        principal: l.principal,
        annual_rate: l.annual_rate,
        months: l.months,
        start_date: l.start_date,
        created_at: l.created_at || now,
      },
    }));
  const repaymentOps: BatchOp[] = merged.repayments
    .filter((p) => !existingRepayments.has(p.id))
    .map((p) => ({
      collectionName: "repayments",
      id: p.id,
      data: {
        ownerId: uid,
        loan_id: p.loan_id,
        amount: p.amount,
        paid_on: p.paid_on,
        note: p.note ?? null,
        created_at: p.created_at || now,
      },
    }));

  await commitBatches(firmOps);
  await commitBatches(customerOps);
  await commitBatches(loanOps);
  await commitBatches(repaymentOps);

  return {
    firmsAdded: firmOps.length,
    customersAdded: customerOps.length,
    loansAdded: loanOps.length,
    repaymentsAdded: repaymentOps.length,
  };
}
