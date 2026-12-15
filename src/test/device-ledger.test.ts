import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addCustomer, backupBlob, convertLegacyLedger, getLedger, LEGACY_PASSWORD_REQUIRED, restoreBackup } from "@/lib/device-ledger";
import { emptyLedger } from "@/lib/device-schema";

let stored: unknown;
let writes: number;
beforeEach(() => {
  stored = undefined; writes = 0;
  vi.stubGlobal("crypto", webcrypto);
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request: (_name: string, work: () => unknown) => work() } });
  vi.stubGlobal("indexedDB", { open: () => {
    const request = { result: { close: () => {}, transaction: () => {
      const tx = { oncomplete: () => {}, objectStore: () => ({
        get: () => { const read = { result: stored, onsuccess: () => {} }; queueMicrotask(() => read.onsuccess()); return read; },
        put: (value: unknown) => { stored = value; writes++; queueMicrotask(() => tx.oncomplete()); },
      }) }; return tx;
    } }, onsuccess: () => {} };
    queueMicrotask(() => request.onsuccess()); return request;
  } });
});

async function encryptedRecords() {
  const ledger = { ...emptyLedger(), customers: [{ id: "00000000-0000-4000-8000-000000000001", name: "Previous customer", phone: null, address: null, created_at: "2026-12-15" }] };
  const salt = new Uint8Array(16); const iv = new Uint8Array(12);
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode("previous-test-password"), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(ledger)));
  const encode = (bytes: Uint8Array) => btoa(Array.from(bytes, n => String.fromCharCode(n)).join(""));
  return { format: "rf-device-ledger", version: 1, salt: encode(salt), iv: encode(iv), ciphertext: encode(new Uint8Array(ciphertext)) };
}

describe("Device ledger without login", () => {
  it("opens a new device without password and retains saved customers", async () => {
    expect(await getLedger()).toEqual(emptyLedger());
    await addCustomer({ data: { name: "Local customer", phone: "12345", address: "" } });
    expect((await getLedger()).customers[0]?.name).toBe("Local customer");
    expect(writes).toBe(1);
  });
  it("does not overwrite encrypted records before conversion or on a wrong password", async () => {
    stored = await encryptedRecords(); const original = stored;
    await expect(getLedger()).rejects.toThrow(LEGACY_PASSWORD_REQUIRED);
    await expect(convertLegacyLedger("wrong")).rejects.toThrow("Nothing was changed");
    expect(stored).toBe(original); expect(writes).toBe(0);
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
    const value = JSON.stringify(stored); stored = undefined;
    await restoreBackup({ size: value.length, text: async () => value } as File);
    expect((await getLedger()).customers[0]?.name).toBe("Backup customer");
  });
});
