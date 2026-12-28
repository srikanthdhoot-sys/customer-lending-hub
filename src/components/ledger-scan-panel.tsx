import { Camera, ImagePlus, Loader2, Plus, Trash2, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getFirebaseAuth } from "@/lib/firebase";
import { addCustomersAndLoansRecords } from "@/lib/ledger-store";
import {
  compressImageForScan,
  createBlankScannedRow,
  normalizeScannedRows,
  scannedRowsToImportItems,
  type ScannedLedgerRow,
} from "@/lib/ledger-scan";

const inputCls = "w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs";

export function LedgerScanPanel({
  firmId,
  firmName,
  onImported,
  onCancel,
}: {
  firmId: string;
  firmName: string;
  onImported: (message: string) => Promise<void>;
  onCancel: () => void;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const [defaultRate, setDefaultRate] = useState("12");
  const [defaultMonths, setDefaultMonths] = useState("12");
  const [pagePrefix, setPagePrefix] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [zoomed, setZoomed] = useState(false);
  const [rows, setRows] = useState<ScannedLedgerRow[]>([]);
  const [pageTitle, setPageTitle] = useState("");
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [skipDuplicates, setSkipDuplicates] = useState(true);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const defaults = {
    defaultRate: Math.max(0, Number(defaultRate) || 0),
    defaultMonths: Math.max(1, Math.floor(Number(defaultMonths) || 12)),
    pagePrefix,
  };

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setErrorMsg("");
    setStatusMsg("");
    setScanning(true);
    try {
      const compressed = await compressImageForScan(file);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(compressed.previewUrl);

      let idToken = "";
      try {
        const user = getFirebaseAuth().currentUser;
        if (user) idToken = await user.getIdToken();
      } catch {
        // Signed-out / local mode
      }

      if (!idToken) {
        setStatusMsg(
          "Photo loaded! Sign in with Google for automatic handwriting reading — or tap “+ Add row” below to type from the photo.",
        );
        if (!rows.length) setRows([createBlankScannedRow(defaults)]);
        return;
      }

      const resp = await fetch("/api/scan-ledger", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          imageBase64: compressed.base64,
          mimeType: compressed.mimeType,
          firmName,
          defaultRate: defaults.defaultRate,
          defaultMonths: defaults.defaultMonths,
          pagePrefix: defaults.pagePrefix,
        }),
      });

      const payload = (await resp.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
        page_title?: string;
        rows?: unknown[];
      };

      if (!resp.ok) {
        if (payload.code === "MISSING_API_KEY") {
          setStatusMsg(
            payload.error ||
              "Automatic reading needs GEMINI_API_KEY on Cloud Run. You can still transcribe straight from the photo below.",
          );
          if (!rows.length) setRows([createBlankScannedRow(defaults)]);
          return;
        }
        throw new Error(payload.error || "Could not scan this photo.");
      }

      const extracted = normalizeScannedRows(payload.rows ?? [], defaults);
      setPageTitle(payload.page_title ?? "");
      if (extracted.length === 0) {
        setStatusMsg(
          "No entries were clearly detected. Try a brighter, closer photo or tap “+ Add row” below.",
        );
        setRows([createBlankScannedRow(defaults)]);
      } else {
        setRows(extracted);
        const lowCount = extracted.filter((r) => r.confidence !== "high").length;
        setStatusMsg(
          `Found ${extracted.length} row${extracted.length === 1 ? "" : "s"}${lowCount > 0 ? ` (${lowCount} highlighted — please double-check against the photo)` : ""}. Review and edit before importing.`,
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not process photo.");
      if (!rows.length) setRows([createBlankScannedRow(defaults)]);
    } finally {
      setScanning(false);
    }
  }

  function updateRow(id: string, patch: Partial<ScannedLedgerRow>) {
    setRows((cur) => cur.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  function removeRow(id: string) {
    setRows((cur) => cur.filter((r) => r.id !== id));
  }

  const validation = scannedRowsToImportItems(rows);
  const errorMap = new Map(validation.errors.map((e) => [e.rowId, e.message]));

  async function handleImport() {
    if (!rows.length || validation.errors.length > 0 || !validation.items.length) return;
    setImporting(true);
    setErrorMsg("");
    try {
      const result = await addCustomersAndLoansRecords({
        firm_id: firmId,
        items: validation.items,
        skipDuplicates,
      });
      const parts = [
        `Imported ${result.customersAdded} customer${result.customersAdded === 1 ? "" : "s"}`,
      ];
      if (result.loansAdded > 0) {
        parts.push(`${result.loansAdded} loan${result.loansAdded === 1 ? "" : "s"}`);
      }
      if (result.repaymentsAdded > 0) {
        parts.push(
          `${result.repaymentsAdded} EMI payment${result.repaymentsAdded === 1 ? "" : "s"}`,
        );
      }
      if (result.skipped > 0) parts.push(`${result.skipped} duplicate(s) skipped`);
      await onImported(`${parts.join(", ")} into ${firmName}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not import scanned rows.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <section className="mt-4 space-y-4 rounded-2xl border border-primary/25 bg-card p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-lg">Scan paper ledger page → {firmName}</h3>
          <p className="text-xs text-muted-foreground">
            Snap a clear photo in good light. Extracted entries appear below so you can check and
            edit every digit before importing.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="text-xs font-medium text-muted-foreground underline"
        >
          Cancel
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:max-w-lg">
        <label className="text-[11px] font-medium text-muted-foreground">
          Default Rate %/yr
          <input
            type="number"
            min="0"
            step="0.01"
            value={defaultRate}
            onChange={(e) => setDefaultRate(e.target.value)}
            className={`${inputCls} mt-1`}
          />
        </label>
        <label className="text-[11px] font-medium text-muted-foreground">
          Default Months
          <input
            type="number"
            min="1"
            value={defaultMonths}
            onChange={(e) => setDefaultMonths(e.target.value)}
            className={`${inputCls} mt-1`}
          />
        </label>
        <label className="text-[11px] font-medium text-muted-foreground">
          Book / Page prefix
          <input
            value={pagePrefix}
            onChange={(e) => setPagePrefix(e.target.value)}
            placeholder="e.g. Book 1"
            className={`${inputCls} mt-1`}
          />
        </label>
      </div>

      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => void handleFile(e)}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleFile(e)}
      />

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={scanning}
          onClick={() => cameraRef.current?.click()}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-sm disabled:opacity-50"
        >
          {scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
          {scanning ? "Reading page…" : "Take photo"}
        </button>
        <button
          type="button"
          disabled={scanning}
          onClick={() => galleryRef.current?.click()}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
        >
          <ImagePlus className="h-4 w-4" />
          Choose photo
        </button>
        <button
          type="button"
          onClick={() => setRows((cur) => [...cur, createBlankScannedRow(defaults)])}
          className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium hover:bg-muted"
        >
          <Plus className="h-3.5 w-3.5" />
          Add row
        </button>
      </div>

      {previewUrl && (
        <div className="space-y-2 rounded-xl border bg-muted/40 p-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-muted-foreground">
              Captured page{pageTitle ? ` — ${pageTitle}` : ""}
            </span>
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              className="inline-flex items-center gap-1 rounded-md border bg-card px-2 py-0.5 text-[11px] font-medium"
            >
              {zoomed ? <ZoomOut className="h-3 w-3" /> : <ZoomIn className="h-3 w-3" />}
              {zoomed ? "Fit" : "Zoom"}
            </button>
          </div>
          <div
            className={`overflow-auto rounded-lg border bg-black/5 ${zoomed ? "max-h-[70vh]" : "max-h-56"}`}
          >
            <img
              src={previewUrl}
              alt="Scanned ledger page preview"
              className={zoomed ? "w-[180%] max-w-none" : "mx-auto max-h-56 w-auto object-contain"}
            />
          </div>
        </div>
      )}

      {statusMsg && (
        <p
          role="status"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-foreground"
        >
          {statusMsg}
        </p>
      )}
      {errorMsg && (
        <p role="alert" className="text-xs text-destructive">
          {errorMsg}
        </p>
      )}

      {rows.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Review &amp; edit ({rows.length} row{rows.length === 1 ? "" : "s"})
            </p>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={skipDuplicates}
                onChange={(e) => setSkipDuplicates(e.target.checked)}
              />
              Skip duplicates
            </label>
          </div>

          <div className="space-y-2.5">
            {rows.map((row, idx) => {
              const rowErr = errorMap.get(row.id);
              const warnTone = row.confidence !== "high" || Boolean(row.warning);
              return (
                <div
                  key={row.id}
                  className={`space-y-2 rounded-xl border p-3 ${
                    rowErr
                      ? "border-destructive/50 bg-destructive/5"
                      : warnTone
                        ? "border-amber-500/40 bg-amber-500/5"
                        : "bg-background"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-semibold">Row {idx + 1}</span>
                      {row.confidence !== "high" && (
                        <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:text-amber-200">
                          Check ({row.confidence})
                        </span>
                      )}
                      {row.warning && (
                        <span className="text-[10px] text-amber-800 dark:text-amber-300">
                          {row.warning}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeRow(row.id)}
                      aria-label={`Remove row ${idx + 1}`}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-destructive hover:bg-destructive/10"
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <label className="col-span-2 text-[10px] uppercase tracking-wider text-muted-foreground sm:col-span-1">
                      Name *
                      <input
                        value={row.name}
                        onChange={(e) => updateRow(row.id, { name: e.target.value })}
                        className={`${inputCls} mt-0.5 normal-case`}
                      />
                    </label>
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Page Ref
                      <input
                        value={row.page_ref}
                        onChange={(e) => updateRow(row.id, { page_ref: e.target.value })}
                        placeholder="p. 12"
                        className={`${inputCls} mt-0.5 normal-case`}
                      />
                    </label>
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Phone
                      <input
                        value={row.phone}
                        onChange={(e) => updateRow(row.id, { phone: e.target.value })}
                        className={`${inputCls} mt-0.5 normal-case`}
                      />
                    </label>
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Address / Note
                      <input
                        value={row.address}
                        onChange={(e) => updateRow(row.id, { address: e.target.value })}
                        className={`${inputCls} mt-0.5 normal-case`}
                      />
                    </label>
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Amount (₹)
                      <input
                        value={row.principal}
                        onChange={(e) => updateRow(row.id, { principal: e.target.value })}
                        placeholder="50000"
                        className={`${inputCls} mt-0.5 normal-case`}
                      />
                    </label>
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Rate %/yr
                      <input
                        value={row.annual_rate}
                        onChange={(e) => updateRow(row.id, { annual_rate: e.target.value })}
                        className={`${inputCls} mt-0.5 normal-case`}
                      />
                    </label>
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Months
                      <input
                        value={row.months}
                        onChange={(e) => updateRow(row.id, { months: e.target.value })}
                        className={`${inputCls} mt-0.5 normal-case`}
                      />
                    </label>
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Start Date
                      <input
                        type="date"
                        value={row.start_date}
                        onChange={(e) => updateRow(row.id, { start_date: e.target.value })}
                        className={`${inputCls} mt-0.5 normal-case`}
                      />
                    </label>
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      EMIs Paid
                      <input
                        type="number"
                        min="0"
                        value={row.emis_paid}
                        onChange={(e) => updateRow(row.id, { emis_paid: e.target.value })}
                        className={`${inputCls} mt-0.5 normal-case`}
                      />
                    </label>
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground sm:col-span-2">
                      Guarantor
                      <input
                        value={row.guarantor_name}
                        onChange={(e) => updateRow(row.id, { guarantor_name: e.target.value })}
                        className={`${inputCls} mt-0.5 normal-case`}
                      />
                    </label>
                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Notes
                      <input
                        value={row.notes}
                        onChange={(e) => updateRow(row.id, { notes: e.target.value })}
                        className={`${inputCls} mt-0.5 normal-case`}
                      />
                    </label>
                  </div>

                  {rowErr && (
                    <p role="alert" className="text-xs font-medium text-destructive">
                      {rowErr}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={importing || validation.errors.length > 0 || !validation.items.length}
              onClick={() => void handleImport()}
              className="rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {importing
                ? "Importing…"
                : `Import ${validation.items.length} row${validation.items.length === 1 ? "" : "s"} into ${firmName}`}
            </button>
            {validation.errors.length > 0 && (
              <span className="text-xs text-destructive">
                Fix {validation.errors.length} highlighted row
                {validation.errors.length === 1 ? "" : "s"} first.
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
