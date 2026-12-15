import { z } from "zod";
import { customerInput, emptyLedger, loanInput, mergeLedgers, paymentInput, validateLedger, type DeviceLedger } from "./device-schema";

const envelopeSchema = z.object({ format: z.literal("rf-device-ledger"), version: z.literal(1), salt: z.string().min(1), iv: z.string().min(1), ciphertext: z.string().min(1) });
type Envelope = z.infer<typeof envelopeSchema>;
const localSchema = z.object({ format: z.literal("rf-device-ledger"), version: z.literal(2), ledger: z.unknown() });
export const LEGACY_PASSWORD_REQUIRED = "Convert your previous encrypted device ledger";

function encode(bytes: Uint8Array): string { return btoa(Array.from(bytes, (n) => String.fromCharCode(n)).join("")); }
function decode(value: string): Uint8Array<ArrayBuffer> { return Uint8Array.from(atob(value), (c) => c.charCodeAt(0)); }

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
  } finally { db.close(); }
}

async function writeEnvelope(value: unknown): Promise<void> {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("vault", "readwrite");
      tx.objectStore("vault").put(value, "ledger");
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(new Error("Could not save. Device storage may be full."));
    });
  } finally { db.close(); }
}

async function derive(password: string, salt: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: decode(salt), iterations: 310000, hash: "SHA-256" }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function decrypt(envelope: Envelope, key: CryptoKey): Promise<DeviceLedger> {
  const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(envelope.iv) }, key, decode(envelope.ciphertext));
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
    if (!parsed.success) { localLedger(value); return; }
    let ledger: DeviceLedger;
    try { ledger = await decrypt(parsed.data, await derive(password, parsed.data.salt)); }
    catch { throw new Error("Incorrect previous password or damaged device records. Nothing was changed."); }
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

export async function addCustomer({ data }: { data: z.input<typeof customerInput> }) {
  const input = customerInput.parse(data);
  return change((ledger) => { ledger.customers.push({ ...input, phone: input.phone || null, address: input.address || null, id: crypto.randomUUID(), created_at: new Date().toISOString() }); });
}
export async function addLoan({ data }: { data: z.input<typeof loanInput> }) {
  const input = loanInput.parse(data);
  return change((ledger) => {
    if (!ledger.customers.some((c) => c.id === input.customer_id)) throw new Error("Customer not found");
    ledger.loans.push({ ...input, id: crypto.randomUUID(), created_at: new Date().toISOString() });
  });
}
export async function addRepayment({ data }: { data: z.input<typeof paymentInput> }) {
  const input = paymentInput.parse(data);
  return change((ledger) => {
    if (!ledger.loans.some((l) => l.id === input.loan_id)) throw new Error("Loan not found");
    ledger.repayments.push({ ...input, note: input.note || null, id: crypto.randomUUID(), created_at: new Date().toISOString() });
  });
}

export async function backupBlob(): Promise<Blob> {
  return new Blob([JSON.stringify({ format: "rf-device-ledger", version: 2, ledger: await getLedger() })], { type: "application/json" });
}
export async function restoreBackup(file: File, password = ""): Promise<void> {
  if (file.size > 20 * 1024 * 1024) throw new Error("Backup is too large (maximum 20 MB)");
  const value: unknown = JSON.parse(await file.text());
  const legacy = envelopeSchema.safeParse(value);
  let incoming: DeviceLedger;
  if (legacy.success) {
    try { incoming = await decrypt(legacy.data, await derive(password, legacy.data.salt)); }
    catch { throw new Error("Wrong backup password or damaged backup"); }
  } else incoming = localLedger(value);
  await change((ledger) => { Object.assign(ledger, mergeLedgers(ledger, incoming)); });
}
