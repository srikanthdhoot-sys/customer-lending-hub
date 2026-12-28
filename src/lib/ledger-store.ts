import type { z } from "zod";
import {
  addCloudCustomer,
  addCloudCustomersAndLoans,
  addCloudExpense,
  addCloudLoan,
  addCloudRepayment,
  deleteCloudCustomer,
  deleteCloudExpense,
  deleteCloudLoan,
  deleteCloudRepayment,
  getCloudLedger,
  mergeLedgerIntoCloud,
  setCloudFirmOpeningCash,
  setupCloudFirms,
  updateCloudCustomer,
  updateCloudLoan,
  updateCloudRepayment,
} from "./cloud-ledger";
import type { importedLoanSchema } from "./customer-import";
import {
  addCustomer,
  addCustomersAndLoans,
  addExpense,
  addLoan,
  addRepayment,
  backupBlob,
  deleteCustomer,
  deleteExpense,
  deleteLoan,
  deleteRepayment,
  getLedger,
  restoreBackup,
  setFirmOpeningCash,
  setupFirms,
  updateCustomer,
  updateLoan,
  updateRepayment,
} from "./device-ledger";
import {
  emptyLedger,
  validateLedger,
  type customerInput,
  type DeviceLedger,
  type expenseInput,
  type loanInput,
  type paymentInput,
} from "./device-schema";
import { getFirebaseAuth } from "./firebase";

function activeUid(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return getFirebaseAuth().currentUser?.uid ?? null;
  } catch {
    return null;
  }
}

export async function getActiveLedger(): Promise<DeviceLedger> {
  const uid = activeUid();
  return uid ? getCloudLedger(uid) : getLedger();
}

export async function addCustomerRecord(args: {
  data: z.input<typeof customerInput>;
  firm_id?: string;
}) {
  const uid = activeUid();
  return uid ? addCloudCustomer(uid, args) : addCustomer(args);
}

export async function updateCustomerRecord(args: {
  id: string;
  data: z.input<typeof customerInput>;
  firm_id?: string;
}) {
  const uid = activeUid();
  return uid ? updateCloudCustomer(uid, args) : updateCustomer(args);
}

export async function addLoanRecord(args: {
  data: z.input<typeof loanInput>;
  firm_id?: string;
  emis_paid?: number;
}) {
  const uid = activeUid();
  return uid ? addCloudLoan(uid, args) : addLoan(args);
}

export async function updateLoanRecord(args: {
  id: string;
  data: z.input<typeof loanInput>;
  firm_id?: string;
}) {
  const uid = activeUid();
  return uid ? updateCloudLoan(uid, args) : updateLoan(args);
}

export async function addRepaymentRecord(args: {
  data: z.input<typeof paymentInput>;
  firm_id?: string;
}) {
  const uid = activeUid();
  return uid ? addCloudRepayment(uid, args) : addRepayment(args);
}

export async function updateRepaymentRecord(args: {
  id: string;
  data: z.input<typeof paymentInput>;
  firm_id?: string;
}) {
  const uid = activeUid();
  return uid ? updateCloudRepayment(uid, args) : updateRepayment(args);
}

export async function deleteRepaymentRecord(args: { id: string; firm_id?: string }) {
  const uid = activeUid();
  return uid ? deleteCloudRepayment(uid, args) : deleteRepayment(args);
}

export async function deleteLoanRecord(args: { id: string; firm_id?: string }) {
  const uid = activeUid();
  return uid ? deleteCloudLoan(uid, args) : deleteLoan(args);
}

export async function deleteCustomerRecord(args: { id: string; firm_id?: string }) {
  const uid = activeUid();
  return uid ? deleteCloudCustomer(uid, args) : deleteCustomer(args);
}

export async function addExpenseRecord(args: {
  data: z.input<typeof expenseInput>;
  firm_id: string;
}) {
  const uid = activeUid();
  return uid ? addCloudExpense(uid, args) : addExpense(args);
}

export async function deleteExpenseRecord(args: { id: string; firm_id: string }) {
  const uid = activeUid();
  return uid ? deleteCloudExpense(uid, args) : deleteExpense(args);
}

export async function setFirmOpeningCashRecord(args: { firm_id: string; amount: number | null }) {
  const uid = activeUid();
  return uid ? setCloudFirmOpeningCash(uid, args) : setFirmOpeningCash(args);
}

export async function addCustomersAndLoansRecords(args: {
  items: {
    customer: z.input<typeof customerInput>;
    loan?: z.input<typeof importedLoanSchema>;
  }[];
  firm_id?: string;
  skipDuplicates?: boolean;
}) {
  const uid = activeUid();
  return uid ? addCloudCustomersAndLoans(uid, args) : addCustomersAndLoans(args);
}

export async function setupFirmRecords(names: string[], existingIndex: number) {
  const uid = activeUid();
  return uid ? setupCloudFirms(uid, names, existingIndex) : setupFirms(names, existingIndex);
}

export async function backupActiveBlob(): Promise<Blob> {
  const uid = activeUid();
  if (!uid) return backupBlob();
  return new Blob(
    [JSON.stringify({ format: "rf-device-ledger", version: 2, ledger: await getCloudLedger(uid) })],
    { type: "application/json" },
  );
}

export async function restoreActiveBackup(file: File, password = ""): Promise<void> {
  const uid = activeUid();
  if (!uid) return restoreBackup(file, password);
  if (file.size > 20 * 1024 * 1024) throw new Error("Backup is too large (maximum 20 MB)");
  const value = JSON.parse(await file.text()) as { version?: number; ledger?: unknown };
  if (value?.version === 1) {
    throw new Error(
      "Sign out to decrypt a legacy encrypted backup on your device first, then sign in and sync it to cloud.",
    );
  }
  const incoming = validateLedger(value?.ledger ?? emptyLedger());
  await mergeLedgerIntoCloud(uid, incoming);
}
