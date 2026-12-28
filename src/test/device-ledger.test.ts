import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addCustomer,
  addLoan,
  addRepayment,
  backupBlob,
  convertLegacyLedger,
  deleteCustomer,
  deleteLoan,
  deleteRepayment,
  getLedger,
  LEGACY_PASSWORD_REQUIRED,
  restoreBackup,
  setupFirms,
  updateCustomer,
} from "@/lib/device-ledger";
import { emptyLedger, ledgerForFirm } from "@/lib/device-schema";

let stored: unknown;
let writes: number;
beforeEach(() => {
  stored = undefined;
  writes = 0;
  vi.stubGlobal("crypto", webcrypto);
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: { request: (_name: string, work: () => unknown) => work() },
  });
  vi.stubGlobal("indexedDB", {
    open: () => {
      const request = {
        result: {
          close: () => {},
          transaction: () => {
            const tx = {
              oncomplete: () => {},
              objectStore: () => ({
                get: () => {
                  const read = { result: stored, onsuccess: () => {} };
                  queueMicrotask(() => read.onsuccess());
                  return read;
                },
                put: (value: unknown) => {
                  stored = value;
                  writes++;
                  queueMicrotask(() => tx.oncomplete());
                },
              }),
            };
            return tx;
          },
        },
        onsuccess: () => {},
      };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  });
});

async function encryptedRecords() {
  const ledger = {
    ...emptyLedger(),
    customers: [
      {
        id: "00000000-0000-4000-8000-000000000001",
        name: "Previous customer",
        phone: null,
        address: null,
        created_at: "2026-12-15",
      },
    ],
  };
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode("previous-test-password"),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(JSON.stringify(ledger)),
  );
  const encode = (bytes: Uint8Array) =>
    btoa(Array.from(bytes, (n) => String.fromCharCode(n)).join(""));
  return {
    format: "rf-device-ledger",
    version: 1,
    salt: encode(salt),
    iv: encode(iv),
    ciphertext: encode(new Uint8Array(ciphertext)),
  };
}

describe("Device ledger without login", () => {
  it("opens a new device without password and retains saved customers", async () => {
    expect(await getLedger()).toEqual(emptyLedger());
    await addCustomer({ data: { name: "Local customer", phone: "12345", address: "" } });
    expect((await getLedger()).customers[0]?.name).toBe("Local customer");
    expect(writes).toBe(1);
  });
  it("does not overwrite encrypted records before conversion or on a wrong password", async () => {
    stored = await encryptedRecords();
    const original = stored;
    await expect(getLedger()).rejects.toThrow(LEGACY_PASSWORD_REQUIRED);
    await expect(convertLegacyLedger("wrong")).rejects.toThrow("Nothing was changed");
    expect(stored).toBe(original);
    expect(writes).toBe(0);
  });
  it("converts previous records once, then reads without a password", async () => {
    stored = await encryptedRecords();
    await convertLegacyLedger("previous-test-password");
    expect((await getLedger()).customers[0]?.name).toBe("Previous customer");
    expect(stored).toMatchObject({ version: 2 });
  });
  it("restores a new backup without password", async () => {
    await addCustomer({ data: { name: "Backup customer", phone: "", address: "" } });
    const blob = await backupBlob();
    // jsdom Blob lacks text(), so use the persisted versioned backup payload.
    expect(blob.size).toBeGreaterThan(0);
    const value = JSON.stringify(stored);
    stored = undefined;
    await restoreBackup({ size: value.length, text: async () => value } as File);
    expect((await getLedger()).customers[0]?.name).toBe("Backup customer");
  });
  it("assigns existing records only to the firm chosen during setup", async () => {
    await addCustomer({ data: { name: "Existing customer", phone: "", address: "" } });
    await setupFirms(["RF", "RFC", "ALF"], 1);
    const ledger = await getLedger();
    expect(ledger.firms.map((f) => f.name)).toEqual(["RF", "RFC", "ALF"]);
    expect(ledger.customers[0]?.firm_id).toBe(ledger.firms[1]?.id);
  });
  it("keeps each firm's customers, loans and repayments separate", async () => {
    await setupFirms(["RF", "RFC", "ALF"], 0);
    const firms = (await getLedger()).firms;
    const rf = firms[0];
    const rfc = firms[1];
    if (!rf || !rfc) throw new Error("Missing test firms");
    await addCustomer({ firm_id: rf.id, data: { name: "RF customer", phone: "111", address: "" } });
    await addCustomer({
      firm_id: rfc.id,
      data: { name: "RFC customer", phone: "222", address: "" },
    });
    const customers = (await getLedger()).customers;
    const rfCustomer = customers.find((c) => c.name === "RF customer");
    if (!rfCustomer) throw new Error("Missing RF customer");
    await addLoan({
      firm_id: rf.id,
      data: {
        customer_id: rfCustomer.id,
        principal: 10000,
        annual_rate: 12,
        months: 10,
        start_date: "2026-01-01",
      },
    });
    const loan = (await getLedger()).loans[0];
    if (!loan) throw new Error("Missing test loan");
    await addRepayment({
      firm_id: rf.id,
      data: { loan_id: loan.id, amount: 1000, paid_on: "2026-02-01", note: "RF payment" },
    });
    await expect(
      addLoan({
        firm_id: rfc.id,
        data: {
          customer_id: rfCustomer.id,
          principal: 5000,
          annual_rate: 12,
          months: 5,
          start_date: "2026-01-01",
        },
      }),
    ).rejects.toThrow("Customer not found");
    await expect(
      addRepayment({
        firm_id: rfc.id,
        data: { loan_id: loan.id, amount: 500, paid_on: "2026-02-01", note: "Wrong firm" },
      }),
    ).rejects.toThrow("Loan not found");
    const ledger = await getLedger();
    const rfBook = ledgerForFirm(ledger, rf.id);
    const rfcBook = ledgerForFirm(ledger, rfc.id);
    expect(rfBook.customers.map((c) => c.name)).toEqual(["RF customer"]);
    expect(rfBook.loans).toHaveLength(1);
    expect(rfBook.repayments).toHaveLength(1);
    expect(rfcBook.customers.map((c) => c.name)).toEqual(["RFC customer"]);
    expect(rfcBook.loans).toEqual([]);
    expect(rfcBook.repayments).toEqual([]);
  });
  it("round-trips all firms in a backup without mixing their books", async () => {
    await setupFirms(["RF", "RFC", "ALF"], 0);
    const rf = (await getLedger()).firms[0];
    if (!rf) throw new Error("Missing RF");
    await addCustomer({
      firm_id: rf.id,
      data: { name: "Backed up RF customer", phone: "", address: "" },
    });
    const value = JSON.stringify(stored);
    stored = undefined;
    await restoreBackup({ size: value.length, text: async () => value } as File);
    const ledger = await getLedger();
    expect(ledger.firms.map((f) => f.name)).toEqual(["RF", "RFC", "ALF"]);
    expect(ledgerForFirm(ledger, rf.id).customers[0]?.name).toBe("Backed up RF customer");
    expect(ledger.customers).toHaveLength(1);
  });
  it("never auto-assigns an old firm-free backup to an existing firm", async () => {
    await setupFirms(["RF", "RFC", "ALF"], 0);
    const original = stored;
    const old = {
      ...emptyLedger(),
      customers: [
        {
          id: "00000000-0000-4000-8000-000000000002",
          name: "Unassigned customer",
          phone: null,
          address: null,
          created_at: "2026-12-15",
        },
      ],
    };
    const value = JSON.stringify({ format: "rf-device-ledger", version: 2, ledger: old });
    await expect(
      restoreBackup({ size: value.length, text: async () => value } as File),
    ).rejects.toThrow("cannot be assigned automatically");
    expect(stored).toBe(original);
  });
  it("edits a customer and supports firm-scoped undo/delete with cascades", async () => {
    await setupFirms(["RF", "RFC", "ALF"], 0);
    const firms = (await getLedger()).firms;
    const rf = firms[0]!;
    const rfc = firms[1]!;
    await addCustomer({
      firm_id: rf.id,
      data: { name: "Asha", phone: "9876543210", address: "Old" },
    });
    const cust = (await getLedger()).customers[0]!;

    await expect(
      updateCustomer({
        firm_id: rfc.id,
        id: cust.id,
        data: { name: "Hack", phone: "", address: "" },
      }),
    ).rejects.toThrow("Customer not found");

    await updateCustomer({
      firm_id: rf.id,
      id: cust.id,
      data: { name: "Asha Devi", phone: "9999988888", address: "Main Rd" },
    });
    expect((await getLedger()).customers[0]).toMatchObject({
      name: "Asha Devi",
      phone: "9999988888",
      address: "Main Rd",
    });

    await addLoan({
      firm_id: rf.id,
      data: {
        customer_id: cust.id,
        principal: 10000,
        annual_rate: 12,
        months: 10,
        start_date: "2026-01-01",
      },
    });
    const loan = (await getLedger()).loans[0]!;
    const pay1 = await addRepayment({
      firm_id: rf.id,
      data: { loan_id: loan.id, amount: 1100, paid_on: "2026-02-01", note: "First" },
    });
    await addRepayment({
      firm_id: rf.id,
      data: { loan_id: loan.id, amount: 1100, paid_on: "2026-03-01", note: "Second" },
    });

    await expect(deleteRepayment({ firm_id: rfc.id, id: pay1.id })).rejects.toThrow(
      "Payment not found",
    );
    await deleteRepayment({ firm_id: rf.id, id: pay1.id });
    expect((await getLedger()).repayments).toHaveLength(1);

    await deleteLoan({ firm_id: rf.id, id: loan.id });
    expect((await getLedger()).loans).toHaveLength(0);
    expect((await getLedger()).repayments).toHaveLength(0);

    await addLoan({
      firm_id: rf.id,
      data: {
        customer_id: cust.id,
        principal: 5000,
        annual_rate: 0,
        months: 5,
        start_date: "2026-04-01",
      },
    });
    const loan2 = (await getLedger()).loans[0]!;
    await addRepayment({
      firm_id: rf.id,
      data: { loan_id: loan2.id, amount: 1000, paid_on: "2026-05-01", note: "" },
    });
    await deleteCustomer({ firm_id: rf.id, id: cust.id });
    const after = await getLedger();
    expect(after.customers).toHaveLength(0);
    expect(after.loans).toHaveLength(0);
    expect(after.repayments).toHaveLength(0);
  });
  it("stores page_ref and extra customer details and records backdated loan EMIs paid", async () => {
    await setupFirms(["RF", "RFC", "ALF"], 0);
    const rf = (await getLedger()).firms[0]!;
    await addCustomer({
      firm_id: rf.id,
      data: {
        name: "Suresh Kumar",
        phone: "9876543210",
        address: "MG Road",
        page_ref: "Book 2, p. 45",
        alt_phone: "9876500000",
        id_proof: "Aadhaar XXXX-4321",
        guarantor_name: "Mahesh",
        guarantor_phone: "9999911111",
        notes: "Shop owner",
      },
    });
    const cust = (await getLedger()).customers[0]!;
    expect(cust).toMatchObject({
      page_ref: "Book 2, p. 45",
      alt_phone: "9876500000",
      id_proof: "Aadhaar XXXX-4321",
      guarantor_name: "Mahesh",
      guarantor_phone: "9999911111",
      notes: "Shop owner",
    });

    const result = await addLoan({
      firm_id: rf.id,
      data: {
        customer_id: cust.id,
        principal: 12000,
        annual_rate: 0,
        months: 12,
        start_date: "2026-06-15",
      },
      emis_paid: 4,
    });
    expect(result.repaymentsAdded).toBe(4);
    const ledger = await getLedger();
    const payments = ledger.repayments.filter((p) => p.loan_id === result.loanId);
    expect(payments).toHaveLength(4);
    expect(payments.map((p) => p.paid_on)).toEqual([
      "2026-07-15",
      "2026-08-15",
      "2026-09-15",
      "2026-10-15",
    ]);
    expect(payments.every((p) => p.amount === 1000)).toBe(true);
    expect(payments[0]?.note).toBe("Backdated EMI 1/12");

    await expect(
      addLoan({
        firm_id: rf.id,
        data: {
          customer_id: cust.id,
          principal: 5000,
          annual_rate: 0,
          months: 5,
          start_date: "2026-06-15",
        },
        emis_paid: 6,
      }),
    ).rejects.toThrow("cannot exceed total months");
  });
});
