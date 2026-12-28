import { webcrypto } from "node:crypto";
import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildCustomerImportPreview,
  customerDuplicateKey,
  parseCsvMatrix,
  readCustomerFile,
} from "@/lib/customer-import";
import { addCustomer, addCustomers, getLedger, setupFirms } from "@/lib/device-ledger";
import { ledgerForFirm } from "@/lib/device-schema";

let stored: unknown;
beforeEach(() => {
  stored = undefined;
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

describe("parseCsvMatrix", () => {
  it("parses UTF-8 BOM, CRLF, quoted commas, and escaped quotes", () => {
    const csv = '\uFEFFName,Phone,Address\r\n"Asha, Sharma","98200 ""01""","Pune, MH"\r\n\r\n';
    expect(parseCsvMatrix(csv)).toEqual([
      ["Name", "Phone", "Address"],
      ["Asha, Sharma", '98200 "01"', "Pune, MH"],
    ]);
  });

  it("throws on an unclosed quote", () => {
    expect(() => parseCsvMatrix('Name,Phone\n"Broken,999')).toThrow(/unclosed quote/i);
  });
});

describe("buildCustomerImportPreview", () => {
  it("maps header aliases, flags duplicates within firm/file, and reports invalid rows", () => {
    const preview = buildCustomerImportPreview(
      [
        ["Customer Name", "Mobile Number", "City"],
        ["Asha Sharma", "98200-11101", "Pune"], // duplicate of existing
        ["Rajesh Patel", "9820011102", "Nashik"], // ready
        ["Rajesh Patel", "98200 11102", "Nashik"], // repeated in file
        ["", "9820011103", "Nagpur"], // invalid (missing name)
        ["Meera Joshi", "9820011104", "Solapur"], // ready
      ],
      [{ name: "asha sharma", phone: "9820011101" }],
      true,
    );

    expect(preview.ready).toEqual([
      { name: "Rajesh Patel", phone: "9820011102", address: "Nashik" },
      { name: "Meera Joshi", phone: "9820011104", address: "Solapur" },
    ]);
    expect(preview.duplicateCount).toBe(2);
    expect(preview.invalidCount).toBe(1);
    expect(preview.rows.map((r) => r.status)).toEqual([
      "duplicate",
      "ready",
      "duplicate",
      "invalid",
      "ready",
    ]);
  });

  it("allows duplicates when skipDuplicates is false", () => {
    const preview = buildCustomerImportPreview(
      [
        ["Name", "Phone"],
        ["Asha Sharma", "9820011101"],
      ],
      [{ name: "Asha Sharma", phone: "9820011101" }],
      false,
    );
    expect(preview.ready).toHaveLength(1);
    expect(preview.duplicateCount).toBe(0);
  });

  it("requires a Name header", () => {
    expect(() =>
      buildCustomerImportPreview(
        [
          ["Phone", "Address"],
          ["9999900001", "Pune"],
        ],
        [],
      ),
    ).toThrow(/Name column/i);
  });

  it("normalizes duplicate keys consistently", () => {
    expect(customerDuplicateKey({ name: "  Asha   Sharma ", phone: "+91 98200-11101" })).toBe(
      customerDuplicateKey({ name: "asha sharma", phone: "919820011101" }),
    );
  });
});

describe("readCustomerFile", () => {
  it("reads .xlsx workbooks including numeric phone numbers", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Customers");
    ws.addRow(["Party Name", "Contact", "Location"]);
    ws.addRow(["Kiran Rao", 9820012345, "Mumbai"]);
    const buffer = await wb.xlsx.writeBuffer();
    const file = {
      name: "customers.xlsx",
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      size: buffer.byteLength,
      arrayBuffer: async () => buffer,
    } as unknown as File;

    const matrix = await readCustomerFile(file);
    const preview = buildCustomerImportPreview(matrix, []);
    expect(preview.ready).toEqual([{ name: "Kiran Rao", phone: "9820012345", address: "Mumbai" }]);
  });

  it("rejects unsupported file extensions and oversized files", async () => {
    await expect(
      readCustomerFile({ name: "notes.txt", type: "text/plain", size: 10 } as File),
    ).rejects.toThrow(/\.csv or \.xlsx/i);
    await expect(
      readCustomerFile({ name: "big.csv", type: "text/csv", size: 6 * 1024 * 1024 } as File),
    ).rejects.toThrow(/5 MB/i);
  });
});

describe("addCustomers", () => {
  it("imports atomically scoped to the chosen firm and isolates duplicates per firm", async () => {
    await setupFirms(["RF", "RFC", "ALF"], 0);
    const { firms } = await getLedger();
    const [rf, rfc] = firms;
    if (!rf || !rfc) throw new Error("Expected firms");

    await addCustomer({
      firm_id: rf.id,
      data: { name: "Asha Sharma", phone: "9820011101", address: "Pune" },
    });

    const rfResult = await addCustomers({
      firm_id: rf.id,
      rows: [
        { name: "asha sharma", phone: "98200-11101", address: "Pune" },
        { name: "Rajesh Patel", phone: "9820011102", address: "" },
        { name: "Rajesh Patel", phone: "9820011102", address: "" },
      ],
      skipDuplicates: true,
    });
    expect(rfResult).toEqual({ ok: true, added: 1, skipped: 2 });

    // Same customer name+phone in RFC is NOT a duplicate of RF.
    const rfcResult = await addCustomers({
      firm_id: rfc.id,
      rows: [{ name: "Asha Sharma", phone: "9820011101", address: "Mumbai" }],
      skipDuplicates: true,
    });
    expect(rfcResult).toEqual({ ok: true, added: 1, skipped: 0 });

    const ledger = await getLedger();
    expect(ledgerForFirm(ledger, rf.id).customers.map((c) => c.name)).toEqual([
      "Asha Sharma",
      "Rajesh Patel",
    ]);
    expect(ledgerForFirm(ledger, rfc.id).customers.map((c) => c.name)).toEqual(["Asha Sharma"]);
  });

  it("rejects imports targeting an invalid firm", async () => {
    await setupFirms(["RF", "RFC", "ALF"], 0);
    await expect(
      addCustomers({
        firm_id: "00000000-0000-4000-8000-000000000099",
        rows: [{ name: "Test", phone: "", address: "" }],
      }),
    ).rejects.toThrow(/Choose a firm/i);
  });
});
