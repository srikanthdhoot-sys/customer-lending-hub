import { z } from "zod";
import { customerInput, emptyLedger, loanInput, mergeLedgers, paymentInput, validateLedger, type DeviceLedger } from "./device-schema";

const envelopeSchema = z.object({ format: z.literal("rf-device-ledger"), version: z.literal(1), salt: z.string().min(1), iv: z.string().min(1), ciphertext: z.string().min(1) });
type Envelope = z.infer<typeof envelopeSchema>;
let session: { key: CryptoKey; salt: string } | undefined;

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

async function readEnvelope(): Promise<Envelope | undefined> {
  const db = await database();
  try {
    const value = await new Promise<unknown>((resolve, reject) => {
      const request = db.transaction("vault", "readonly").objectStore("vault").get("ledger");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error("Could not read device storage"));
    });
    return value === undefined ? undefined : envelopeSchema.parse(value);
  } finally { db.close(); }
}

async function writeEnvelope(value: Envelope): Promise<void> {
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

async function encrypt(ledger: DeviceLedger, active: { key: CryptoKey; salt: string }): Promise<Envelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, active.key, new TextEncoder().encode(JSON.stringify(ledger)));
  return { format: "rf-device-ledger", version: 1, salt: active.salt, iv: encode(iv), ciphertext: encode(new Uint8Array(ciphertext)) };
}

async function exclusive<T>(work: () => Promise<T>): Promise<T> {
  if (!navigator.locks) throw new Error("Use an up-to-date browser for safe device storage");
  return navigator.locks.request("rf-ledger-write", work);
}

export async function hasDeviceLedger(): Promise<boolean> { return !!await readEnvelope(); }
export function isDeviceUnlocked(): boolean { return !!session; }
export async function lockApp(): Promise<void> { session = undefined; }

export async function setupDevice(password: string): Promise<void> {
  if (password.length < 8) throw new Error("Use at least 8 characters for your device password");
  await exclusive(async () => {
    if (await readEnvelope()) throw new Error("This device already has a ledger. Open it with its password.");
    const salt = encode(crypto.getRandomValues(new Uint8Array(16)));
    const key = await derive(password, salt);
    const active = { key, salt };
    await writeEnvelope(await encrypt(emptyLedger(), active));
    session = active;
  });
  // Best effort only: backup files remain essential even if persistence is granted.
  void navigator.storage?.persist?.().catch(() => false);
}

export async function unlockApp({ data }: { data: { password: string } }): Promise<{ ok: boolean }> {
  session = undefined;
  const envelope = await readEnvelope();
  if (!envelope) throw new Error("Set up a device ledger first");
  const key = await derive(data.password, envelope.salt);
  try { await decrypt(envelope, key); } catch { return { ok: false }; }
  session = { key, salt: envelope.salt };
  return { ok: true };
}

export async function getLedger(): Promise<DeviceLedger> {
  const active = session;
  if (!active) throw new Error("Locked");
  const envelope = await readEnvelope();
  if (!envelope || envelope.salt !== active.salt) { session = undefined; throw new Error("Reopen your device ledger"); }
  return decrypt(envelope, active.key);
}

async function change(work: (ledger: DeviceLedger) => void): Promise<{ ok: true }> {
  return exclusive(async () => {
    const active = session;
    if (!active) throw new Error("Locked");
    const ledger = await getLedger();
    work(ledger);
    const envelope = await encrypt(validateLedger(ledger), active);
    if (session !== active) throw new Error("Locked");
    await writeEnvelope(envelope);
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
  await getLedger();
  const envelope = await readEnvelope();
  return new Blob([JSON.stringify(envelope)], { type: "application/json" });
}
export async function restoreBackup(file: File, password: string): Promise<void> {
  if (file.size > 20 * 1024 * 1024) throw new Error("Backup is too large (maximum 20 MB)");
  const envelope = envelopeSchema.parse(JSON.parse(await file.text()));
  const key = await derive(password, envelope.salt);
  let incoming: DeviceLedger;
  try { incoming = await decrypt(envelope, key); } catch { throw new Error("Wrong backup password or damaged backup"); }
  await change((ledger) => { Object.assign(ledger, mergeLedgers(ledger, incoming)); });
}