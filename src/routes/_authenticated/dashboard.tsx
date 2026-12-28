import { createFileRoute, Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
  queryOptions,
  useQueryErrorResetBoundary,
} from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownLeft,
  BarChart3,
  Building2,
  CalendarCheck2,
  Camera,
  Clock,
  Download,
  FileSpreadsheet,
  History,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Printer,
  Search,
  Share2,
  Trash2,
  Undo2,
  Upload,
  Users,
  Wallet,
} from "lucide-react";
import { useState } from "react";
import { AllFirmsSummary } from "@/components/all-firms-summary";
import { CloudAuthBar } from "@/components/cloud-auth-bar";
import { CollectionSheet } from "@/components/collection-sheet";
import {
  CustomerCardList,
  LoanFreeCustomerCards,
  statusBadgeClass,
  type LoanCardRow,
} from "@/components/customer-card-list";
import { EmiScheduleView } from "@/components/emi-schedule-view";
import {
  AddLoanPanel,
  CustomerFormFields,
  EditLoanPanel,
  PaymentFormPanel,
  readCustomerForm,
  type DeviceRepayment,
} from "@/components/ledger-forms";
import { LedgerScanPanel } from "@/components/ledger-scan-panel";
import { callHref, whatsappReceiptUrl, whatsappReminderUrl } from "@/lib/contact";
import { useFirebaseAuth } from "@/lib/firebase-auth";
import { convertLegacyLedger, LEGACY_PASSWORD_REQUIRED } from "@/lib/device-ledger";
import {
  addCustomerRecord as addCustomer,
  addCustomersAndLoansRecords as addCustomersAndLoans,
  addLoanRecord as addLoan,
  addRepaymentRecord as addRepayment,
  backupActiveBlob as backupBlob,
  deleteCustomerRecord as deleteCustomer,
  deleteLoanRecord as deleteLoan,
  deleteRepaymentRecord as deleteRepayment,
  getActiveLedger as getLedger,
  restoreActiveBackup as restoreBackup,
  setupFirmRecords as setupFirms,
  updateCustomerRecord as updateCustomer,
  updateLoanRecord as updateLoan,
  updateRepaymentRecord as updateRepayment,
} from "@/lib/ledger-store";
import {
  buildCustomerImportPreview,
  downloadCustomerTemplate,
  readCustomerFile,
  type ExistingCustomerRef,
  type ExistingLoanRef,
} from "@/lib/customer-import";
import { downloadBackup } from "@/lib/device-backup";
import {
  ledgerForFirm,
  nextReceiptNumber,
  PAYMENT_MODE_LABELS,
  repaymentCredit,
  type DeviceLedger,
  type PaymentMode,
} from "@/lib/device-schema";
import { buildEmiSchedule, inr, loanSummary, nextDueDate, splitPrincipalInterest } from "@/lib/emi";
import {
  loanBucketStatus,
  matchesQuery,
  SORT_FIELDS,
  SORT_LABELS,
  sortRows,
  STATUS_FILTERS,
  statusCounts,
  statusesByCustomer,
  type SortDir,
  type SortField,
  type StatusFilter,
} from "@/lib/filters";
import { downloadOrShareReceipt, printReceipt, type ReceiptData } from "@/lib/receipt-image";
import { exportAllCustomers, exportStatement } from "@/lib/statement";

const dataQuery = queryOptions({
  queryKey: ["ledger"],
  queryFn: () => getLedger(),
});

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — Rameshwari Financiers" },
      { name: "description", content: "Your customers, loans and dues." },
      { property: "og:title", content: "Dashboard — Rameshwari Financiers" },
      { property: "og:description", content: "Your customers, loans and dues." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(dataQuery),
  component: Dashboard,
  errorComponent: LedgerError,
  notFoundComponent: () => <p className="p-8">Not found</p>,
});

const field = "mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm";

function LedgerError({ reset, error }: ErrorComponentProps) {
  const router = useRouter();
  const queryError = useQueryErrorResetBoundary();
  const [busy, setBusy] = useState(false);

  const [conversionError, setConversionError] = useState("");

  async function retry() {
    setBusy(true);
    queryError.reset();
    try {
      await router.invalidate();
      reset();
    } finally {
      setBusy(false);
    }
  }

  if (error instanceof Error && error.message === LEGACY_PASSWORD_REQUIRED)
    return (
      <div className="mx-auto max-w-md p-8">
        <h1 className="font-display text-2xl">Keep your previous device records</h1>
        <p className="mt-2 text-sm">
          Your old records are encrypted. Enter their previous password once to remove the password
          protection without losing them. After this, the ledger opens directly.
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const password = String(new FormData(e.currentTarget).get("password") ?? "");
            setBusy(true);
            setConversionError("");
            try {
              await convertLegacyLedger(password);
              await retry();
            } catch (err) {
              setConversionError(
                err instanceof Error
                  ? err.message
                  : "Could not convert records. Nothing was changed.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="mt-4 block text-sm">
            Previous device password
            <input
              className={field}
              type="password"
              name="password"
              autoComplete="current-password"
              required
            />
          </label>
          {conversionError && (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {conversionError}
            </p>
          )}
          <button
            disabled={busy}
            className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground"
          >
            {busy ? "Converting…" : "Keep records and remove password"}
          </button>
        </form>
      </div>
    );

  return (
    <div className="mx-auto max-w-md p-8">
      <h1 className="font-display text-2xl">Your records couldn’t load</h1>
      <p role="alert" className="mt-2 text-sm text-muted-foreground">
        Device storage could not be read. Please try again. Your records have not been changed.
      </p>
      <button
        onClick={() => void retry()}
        disabled={busy}
        className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-60"
      >
        {busy ? "Loading…" : "Try again"}
      </button>
    </div>
  );
}

function FirmSetup({
  customerCount,
  onDone,
}: {
  customerCount: number;
  onDone: (firmId?: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState<"" | "setup" | "restore">("");
  const [error, setError] = useState("");
  const [existing, setExisting] = useState<number | null>(customerCount ? null : 0);
  const names = ["RF", "RFC", "ALF"];

  return (
    <div className="min-h-screen bg-background">
      <header className="bg-primary text-primary-foreground">
        <div className="mx-auto max-w-3xl px-4 py-5">
          <h1 className="font-display text-2xl">Rameshwari Financiers</h1>
          <p className="text-sm opacity-75">Device-only loan ledger</p>
        </div>
      </header>
      <main className="mx-auto max-w-xl px-4 py-10">
        <CloudAuthBar />
        <section className="rounded-xl border bg-card p-6">
          <h2 className="font-display text-2xl">Set up your three firms</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Each firm will have its own customers, loans, repayments, totals and Excel exports.
          </p>
          <form
            className="mt-6 grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (existing === null) return;
              const f = new FormData(e.currentTarget);
              setBusy("setup");
              setError("");
              try {
                const result = await setupFirms(
                  names.map((_, i) => String(f.get(`firm-${i}`) ?? "")),
                  existing,
                );
                await onDone(result.firmId);
              } catch (err) {
                setError(
                  err instanceof Error ? err.message : "Could not set up firms. Please try again.",
                );
              } finally {
                setBusy("");
              }
            }}
          >
            {names.map((name, i) => (
              <label key={name} className="text-sm">
                Firm {i + 1}
                <input
                  className={field}
                  name={`firm-${i}`}
                  defaultValue={name}
                  maxLength={200}
                  required
                />
              </label>
            ))}
            {customerCount > 0 && (
              <fieldset className="rounded-lg border p-4">
                <legend className="px-1 text-sm font-medium">
                  Which firm owns your existing customers?
                </legend>
                <p className="mb-3 text-xs text-muted-foreground">
                  Their loans and repayments will move with them. Nothing is assigned until you
                  choose.
                </p>
                <div className="flex flex-wrap gap-4">
                  {names.map((name, i) => (
                    <label key={name} className="flex items-center gap-2 text-sm">
                      <input
                        type="radio"
                        name="existing-firm"
                        value={i}
                        checked={existing === i}
                        onChange={() => setExisting(i)}
                        required
                      />
                      {name}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <button
              disabled={busy !== "" || existing === null}
              className="w-fit rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
            >
              {busy === "setup" ? "Setting up…" : "Set up firms"}
            </button>
          </form>
          <div className="mt-6 border-t pt-5">
            <h3 className="font-display text-lg">Already have a backup?</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Restore it here before setting up firms. A backup that already contains RF, RFC and
              ALF will reopen those records directly.
            </p>
            <form
              className="mt-3 grid gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const file = f.get("setup-backup");
                if (!(file instanceof File)) return;
                setBusy("restore");
                setError("");
                try {
                  await restoreBackup(file, String(f.get("setup-backup-password") ?? ""));
                  const restored = await getLedger();
                  setExisting(!restored.firms.length && restored.customers.length ? null : 0);
                  await onDone(restored.firms[0]?.id);
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Could not restore backup");
                } finally {
                  setBusy("");
                }
              }}
            >
              <label className="text-sm">
                Backup file
                <input
                  className={field}
                  type="file"
                  name="setup-backup"
                  accept=".json,application/json"
                  required
                />
              </label>
              <label className="text-sm">
                Previous backup password (only for old encrypted backups)
                <input
                  className={field}
                  type="password"
                  name="setup-backup-password"
                  autoComplete="off"
                />
              </label>
              <button
                disabled={busy !== ""}
                className="w-fit rounded-lg border px-4 py-2 text-sm disabled:opacity-50"
              >
                {busy === "restore" ? "Restoring…" : "Restore backup"}
              </button>
            </form>
          </div>
        </section>
      </main>
    </div>
  );
}

function CustomerImportPanel({
  firmId,
  firmName,
  existingCustomers,
  existingLoans,
  onImported,
  onCancel,
  onOpenScan,
}: {
  firmId: string;
  firmName: string;
  existingCustomers: ExistingCustomerRef[];
  existingLoans: ExistingLoanRef[];
  onImported: (message: string) => Promise<void>;
  onCancel: () => void;
  onOpenScan?: () => void;
}) {
  const [matrix, setMatrix] = useState<string[][] | null>(null);
  const [fileName, setFileName] = useState("");
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  let preview: ReturnType<typeof buildCustomerImportPreview> | null = null;
  let previewError = "";
  if (matrix) {
    try {
      preview = buildCustomerImportPreview(
        matrix,
        existingCustomers,
        skipDuplicates,
        existingLoans,
      );
    } catch (err) {
      previewError = err instanceof Error ? err.message : "Could not validate file.";
    }
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setError("");
    setMatrix(null);
    setFileName("");
    if (!file) return;
    setBusy(true);
    try {
      const parsed = await readCustomerFile(file);
      // Validate immediately so header/empty errors appear right away.
      buildCustomerImportPreview(parsed, existingCustomers, skipDuplicates, existingLoans);
      setMatrix(parsed);
      setFileName(file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read file.");
      e.target.value = "";
    } finally {
      setBusy(false);
    }
  }

  async function handleImport() {
    if (!preview || !preview.ready.length) return;
    setBusy(true);
    setError("");
    try {
      const result = await addCustomersAndLoans({
        firm_id: firmId,
        items: preview.ready,
        skipDuplicates,
      });
      const skippedTotal = preview.duplicateCount + result.skipped;
      const addedParts = [
        `${result.customersAdded} ${result.customersAdded === 1 ? "customer" : "customers"}`,
      ];
      if (result.loansAdded > 0) {
        addedParts.push(`${result.loansAdded} ${result.loansAdded === 1 ? "loan" : "loans"}`);
      }
      if (result.repaymentsAdded > 0) {
        addedParts.push(
          `${result.repaymentsAdded} EMI ${result.repaymentsAdded === 1 ? "payment" : "payments"}`,
        );
      }
      const parts = [`Imported ${addedParts.join(", ")} into ${firmName}`];
      if (skippedTotal > 0) parts.push(`${skippedTotal} duplicate(s) skipped`);
      if (preview.invalidCount > 0) parts.push(`${preview.invalidCount} invalid row(s) skipped`);
      await onImported(`${parts.join(" · ")}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import customers.");
    } finally {
      setBusy(false);
    }
  }

  const displayError = error || previewError;

  return (
    <section className="mt-4 space-y-4 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-lg">Import customers &amp; backdated loans</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Upload a <strong>.csv</strong> or <strong>.xlsx</strong> file into{" "}
            <strong>{firmName}</strong>. Required: <strong>Name</strong>. Optional:{" "}
            <strong>Page Ref</strong>, <strong>Phone</strong>, <strong>Alt Phone</strong>,{" "}
            <strong>Address</strong>, <strong>ID Proof</strong>, <strong>Guarantor Name</strong>,{" "}
            <strong>Guarantor Phone</strong>, <strong>Notes</strong>, and backdated loan columns{" "}
            <strong>Principal</strong>, <strong>Annual Rate</strong>, <strong>Months</strong>,{" "}
            <strong>Start Date</strong> (<code>YYYY-MM-DD</code> or <code>DD/MM/YYYY</code>), and{" "}
            <strong>EMIs Paid</strong>.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {onOpenScan && (
            <button
              type="button"
              onClick={onOpenScan}
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/5 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/10"
            >
              <Camera className="h-3.5 w-3.5" />
              Have a paper ledger? Scan a page
            </button>
          )}
          <button
            type="button"
            onClick={downloadCustomerTemplate}
            className="rounded-lg border border-input bg-card px-3 py-1.5 text-xs font-medium"
          >
            Download sample CSV
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <label className="grid gap-1 text-sm max-sm:w-full">
          Customer / loan file (.csv or .xlsx)
          <input
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={busy}
            onChange={(e) => void handleFile(e)}
            className="mt-1 block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-input file:bg-muted file:px-3 file:py-1.5 file:text-xs file:font-medium"
          />
        </label>
        <label className="flex items-center gap-2 text-sm sm:mt-5">
          <input
            type="checkbox"
            checked={skipDuplicates}
            onChange={(e) => setSkipDuplicates(e.target.checked)}
          />
          Skip duplicate customers / identical loans in {firmName}
        </label>
      </div>

      {displayError && (
        <p role="alert" className="text-sm text-destructive">
          {displayError}
        </p>
      )}

      {preview && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-foreground">{fileName}</span>
            <span className="rounded-full bg-primary/10 px-2.5 py-1 text-primary">
              {preview.newCustomerCount} new customer(s)
            </span>
            {preview.loanCount > 0 && (
              <span className="rounded-full bg-accent/25 px-2.5 py-1 text-foreground">
                {preview.loanCount} loan(s)
              </span>
            )}
            {preview.emiPaymentCount > 0 && (
              <span className="rounded-full bg-accent/15 px-2.5 py-1 text-foreground">
                {preview.emiPaymentCount} EMI payment(s)
              </span>
            )}
            {preview.duplicateCount > 0 && (
              <span className="rounded-full bg-muted px-2.5 py-1 text-muted-foreground">
                {preview.duplicateCount} duplicate(s)
              </span>
            )}
            {preview.invalidCount > 0 && (
              <span className="rounded-full bg-destructive/10 px-2.5 py-1 text-destructive">
                {preview.invalidCount} invalid
              </span>
            )}
          </div>

          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted uppercase text-muted-foreground">
                <tr>
                  <th className="whitespace-nowrap px-3 py-2">Row</th>
                  <th className="whitespace-nowrap px-3 py-2">Name</th>
                  <th className="whitespace-nowrap px-3 py-2">Phone</th>
                  <th className="whitespace-nowrap px-3 py-2">Loan</th>
                  <th className="whitespace-nowrap px-3 py-2">Start date</th>
                  <th className="whitespace-nowrap px-3 py-2">EMIs paid</th>
                  <th className="whitespace-nowrap px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.slice(0, 20).map((row) => (
                  <tr key={row.rowNumber} className="border-t">
                    <td className="px-3 py-2 text-muted-foreground">{row.rowNumber}</td>
                    <td className="px-3 py-2 font-medium">{row.name || "—"}</td>
                    <td className="px-3 py-2">{row.phone || "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {row.loan
                        ? `${inr(row.loan.principal)} · ${row.loan.annual_rate}% · ${row.loan.months} mo`
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">{row.loan?.start_date ?? "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {row.loan ? `${row.loan.emis_paid}/${row.loan.months}` : "—"}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={
                          row.status === "ready"
                            ? "text-primary"
                            : row.status === "invalid"
                              ? "text-destructive"
                              : "text-muted-foreground"
                        }
                      >
                        {row.reason}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.rows.length > 20 && (
            <p className="text-xs text-muted-foreground">
              Showing first 20 of {preview.rows.length} rows. All {preview.ready.length} ready
              row(s) will be imported.
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy || !preview || preview.ready.length === 0}
          onClick={() => void handleImport()}
          className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
        >
          {busy
            ? "Working…"
            : preview
              ? `Import ${preview.ready.length} ${preview.ready.length === 1 ? "row" : "rows"} into ${firmName}`
              : `Import into ${firmName}`}
        </button>
        <button type="button" onClick={onCancel} className="text-sm text-muted-foreground">
          Cancel
        </button>
      </div>
    </section>
  );
}

type DeviceCustomer = DeviceLedger["customers"][number];
type LastPaymentNotice = {
  id: string;
  loanId: string;
  customerName: string;
  phone: string | null;
  pageRef: string | null;
  receiptNo: string;
  paymentMode: PaymentMode;
  amount: number;
  lateFee: number;
  waiver: number;
  paidOn: string;
  balanceAfter: number;
  note: string;
};

function Dashboard() {
  const { data } = useSuspenseQuery(dataQuery);
  const { user } = useFirebaseAuth();
  const qc = useQueryClient();
  const saveCustomer = addCustomer;
  const saveLoan = addLoan;
  const savePayment = addRepayment;
  const [backup, setBackup] = useState<Blob | null>(null);
  const [backupError, setBackupError] = useState("");
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [restored, setRestored] = useState(false);
  const [importNotice, setImportNotice] = useState("");
  const [lastPayment, setLastPayment] = useState<LastPaymentNotice | null>(null);
  const [panel, setPanel] = useState<"" | "customer" | "loan" | "import" | "scan">("");
  const [showAllFirms, setShowAllFirms] = useState(false);
  const [showCollectionSheet, setShowCollectionSheet] = useState(false);
  const [payFor, setPayFor] = useState<string | null>(null);
  const [payPreset, setPayPreset] = useState<{ amount: number; note: string } | null>(null);
  const [editingPayment, setEditingPayment] = useState<DeviceRepayment | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<DeviceCustomer | null>(null);
  const [confirmDeleteCustomer, setConfirmDeleteCustomer] = useState(false);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [historyTab, setHistoryTab] = useState<"payments" | "schedule" | "edit">("payments");
  const [confirmDeleteLoan, setConfirmDeleteLoan] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("All");
  const [loanFor, setLoanFor] = useState("");
  const [sort, setSort] = useState<SortField>("name");
  const [dir, setDir] = useState<SortDir>("asc");
  const [selectedFirm, setSelectedFirm] = useState("");

  function resetPanels() {
    setPanel("");
    setPayFor(null);
    setPayPreset(null);
    setEditingPayment(null);
    setEditingCustomer(null);
    setConfirmDeleteCustomer(false);
    setHistoryFor(null);
    setHistoryTab("payments");
    setConfirmDeleteLoan(null);
  }

  function switchFirm(firmId: string) {
    setSelectedFirm(firmId);
    resetPanels();
    setLoanFor("");
    setImportNotice("");
    setLastPayment(null);
  }

  const refresh = () => qc.invalidateQueries({ queryKey: ["ledger"] });
  const run = useMutation({
    mutationFn: async (fn: () => Promise<unknown>) => {
      await fn();
    },
    onSuccess: () => {
      setBackup(null);
      resetPanels();
      void refresh();
    },
  });

  if (!data.firms.length)
    return (
      <FirmSetup
        customerCount={data.customers.length}
        onDone={async (firmId) => {
          if (firmId) setSelectedFirm(firmId);
          await refresh();
        }}
      />
    );
  const firm = data.firms.find((f) => f.id === selectedFirm) ?? data.firms[0];
  if (!firm) return null;
  const firmData = ledgerForFirm(data, firm.id);

  const custName = (id: string) => firmData.customers.find((c) => c.id === id)?.name ?? "—";
  const byId = new Map(firmData.customers.map((c) => [c.id, c]));
  const status = statusesByCustomer(firmData.customers, firmData.loans, firmData.repayments);
  const counts = statusCounts(status);
  const q = search;

  const all = firmData.loans.map((loan) => {
    const paid = firmData.repayments
      .filter((p) => p.loan_id === loan.id)
      .reduce((s, p) => s + repaymentCredit(p), 0);
    const normalized = {
      ...loan,
      principal: Number(loan.principal),
      annual_rate: Number(loan.annual_rate),
    };
    const s = loanSummary(normalized, paid);
    const split = splitPrincipalInterest(
      normalized.principal,
      normalized.annual_rate,
      normalized.months,
      paid,
    );
    const loanStatusValue = loanBucketStatus(normalized, paid);
    const nextDue = nextDueDate(normalized, paid);
    return { loan, s, split, status: loanStatusValue, nextDue };
  });

  const rows = sortRows(
    all.flatMap((r) => {
      const c = byId.get(r.loan.customer_id);
      return c &&
        matchesQuery(c, q) &&
        (filter === "All" || status.get(r.loan.customer_id) === filter || r.status === filter)
        ? [
            {
              loan: r.loan,
              s: r.s,
              split: r.split,
              status: r.status,
              nextDue: r.nextDue,
              customer: c,
              name: c.name,
              balance: r.s.balance,
              overdue: r.s.overdue,
            },
          ]
        : [];
    }),
    sort,
    dir,
  );

  const cardRows: LoanCardRow[] = rows.map((r) => ({
    loan: r.loan,
    customer: r.customer,
    status: r.status,
    nextDue: r.nextDue,
    summary: r.s,
  }));

  const loanFree = sortRows(
    firmData.customers
      .filter((c) => status.get(c.id) === "No loan" && matchesQuery(c, q))
      .map((c) => ({ ...c, balance: 0, overdue: 0 })),
    sort,
    dir,
  );

  const totals = all.reduce(
    (t, r) => ({
      lent: t.lent + Number(r.loan.principal),
      balance: t.balance + r.s.balance,
      overdue: t.overdue + r.s.overdue,
      collected: t.collected + r.s.paid,
      collectedPrincipal: t.collectedPrincipal + r.split.paidPrincipal,
      collectedInterest: t.collectedInterest + r.split.paidInterest,
      balancePrincipal: t.balancePrincipal + r.split.balancePrincipal,
      balanceInterest: t.balanceInterest + r.split.balanceInterest,
    }),
    {
      lent: 0,
      balance: 0,
      overdue: 0,
      collected: 0,
      collectedPrincipal: 0,
      collectedInterest: 0,
      balancePrincipal: 0,
      balanceInterest: 0,
    },
  );

  const activePayLoan = payFor ? (all.find((r) => r.loan.id === payFor) ?? null) : null;
  const activeHistoryLoan = historyFor ? (all.find((r) => r.loan.id === historyFor) ?? null) : null;
  const activeHistoryPayments = activeHistoryLoan
    ? firmData.repayments
        .filter((p) => p.loan_id === activeHistoryLoan.loan.id)
        .sort(
          (a, b) => b.paid_on.localeCompare(a.paid_on) || b.created_at.localeCompare(a.created_at),
        )
    : [];

  function openPay(loanId: string, preset?: { amount: number; note: string }) {
    setHistoryFor(null);
    setEditingCustomer(null);
    setConfirmDeleteCustomer(false);
    setConfirmDeleteLoan(null);
    setPanel("");
    setPayFor(loanId);
    setPayPreset(preset ?? null);
  }

  function openEdit(customer: DeviceCustomer) {
    setPayFor(null);
    setPayPreset(null);
    setHistoryFor(null);
    setConfirmDeleteLoan(null);
    setPanel("");
    setConfirmDeleteCustomer(false);
    setEditingCustomer(customer);
  }

  function openHistory(loanId: string) {
    setPayFor(null);
    setPayPreset(null);
    setEditingCustomer(null);
    setConfirmDeleteCustomer(false);
    setPanel("");
    setConfirmDeleteLoan(null);
    setHistoryFor((cur) => (cur === loanId ? null : loanId));
  }

  const triggerExportStatement = (loan: DeviceLedger["loans"][number]) => {
    void exportStatement(
      custName(loan.customer_id),
      {
        ...loan,
        principal: Number(loan.principal),
        annual_rate: Number(loan.annual_rate),
        page_ref: loan.page_ref,
        collateral_note: loan.collateral_note,
      },
      firmData.repayments
        .filter((p) => p.loan_id === loan.id)
        .map((p) => ({
          amount: Number(p.amount),
          waiver: p.waiver,
          late_fee: p.late_fee,
          payment_mode: p.payment_mode,
          receipt_no: p.receipt_no,
          paid_on: p.paid_on,
          note: p.note,
        })),
      firm.name,
    );
  };

  function form(e: React.FormEvent<HTMLFormElement>) {
    const f = new FormData(e.currentTarget);
    e.preventDefault();
    return (k: string) => String(f.get(k) ?? "").trim();
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="bg-primary text-primary-foreground shadow-sm">
        <div className="mx-auto max-w-6xl px-4 pb-3 pt-4">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <div className="min-w-0">
              <h1 className="truncate font-display text-xl sm:text-2xl">Rameshwari Financiers</h1>
              <p className="text-xs opacity-75">
                {firm.name} · {user ? "Cloud-synced ledger" : "Device-only ledger"}
              </p>
            </div>
            <select
              aria-label="Firm"
              value={firm.id}
              onChange={(e) => switchFirm(e.target.value)}
              className="rounded-lg border border-primary-foreground/30 bg-primary-foreground/10 px-3 py-1.5 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {data.firms.map((f) => (
                <option key={f.id} value={f.id} className="text-foreground">
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          <nav
            aria-label="Main navigation"
            className="mt-3 flex items-center gap-2 border-t border-primary-foreground/15 pt-2.5"
          >
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-foreground sm:text-sm">
              <Users className="h-3.5 w-3.5" />
              Customers
            </span>
            <Link
              to="/reports"
              search={{ firm: firm.id }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary-foreground/10 px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary-foreground/20 sm:text-sm"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Reports
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-4 sm:py-6">
        <CloudAuthBar>
          <div className="space-y-2.5 border-t border-border/60 pt-2.5">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Backup &amp; Restore (all three firms)
            </p>
            <div className="flex flex-wrap gap-2">
              {backup ? (
                <button
                  onClick={() => downloadBackup(backup)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download backup
                </button>
              ) : (
                <button
                  disabled={backupBusy}
                  onClick={async () => {
                    setBackupBusy(true);
                    setBackupError("");
                    try {
                      setBackup(await backupBlob());
                    } catch {
                      setBackupError("Could not prepare backup. Please try again.");
                    } finally {
                      setBackupBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-input bg-card px-3 py-2 text-xs font-medium transition-colors hover:bg-muted disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {backupBusy ? "Preparing…" : "Prepare backup"}
                </button>
              )}
              <button
                onClick={() => {
                  setRestoreOpen(!restoreOpen);
                  setRestored(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-input bg-card px-3 py-2 text-xs font-medium transition-colors hover:bg-muted"
              >
                <Upload className="h-3.5 w-3.5" />
                Restore backup
              </button>
            </div>
            {backupError && (
              <p role="alert" className="text-xs text-destructive">
                {backupError}
              </p>
            )}
            {restored && (
              <p role="status" className="text-xs text-primary">
                Backup restored. Existing records were preserved.
              </p>
            )}
            {restoreOpen && (
              <form
                className="grid gap-3 rounded-lg border bg-card p-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const file = f.get("backup");
                  const password = String(f.get("backup-password") ?? "");
                  if (!(file instanceof File)) return;
                  setBackupBusy(true);
                  setBackupError("");
                  try {
                    await restoreBackup(file, password);
                    setBackup(null);
                    await refresh();
                    setRestoreOpen(false);
                    setRestored(true);
                  } catch (error) {
                    setBackupError(
                      error instanceof Error ? error.message : "Could not restore backup",
                    );
                  } finally {
                    setBackupBusy(false);
                  }
                }}
              >
                <p className="text-xs text-muted-foreground">
                  Choose a JSON backup. Missing records are added; conflicting records are rejected,
                  never overwritten.
                </p>
                <label className="text-xs font-medium">
                  Backup file
                  <input
                    className={field}
                    type="file"
                    name="backup"
                    accept=".json,application/json"
                    required
                  />
                </label>
                <label className="text-xs font-medium">
                  Previous password (only for old encrypted backups)
                  <input
                    className={field}
                    type="password"
                    name="backup-password"
                    autoComplete="off"
                  />
                </label>
                <button
                  disabled={backupBusy}
                  className="w-fit rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground"
                >
                  {backupBusy ? "Restoring…" : "Add backup records"}
                </button>
              </form>
            )}
          </div>
        </CloudAuthBar>

        <section className="grid grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-4">
          {[
            {
              label: "Total lent",
              value: totals.lent,
              sub: "",
              icon: Wallet,
              tone: "neutral" as const,
            },
            {
              label: "Collected",
              value: totals.collected,
              sub: `P ${inr(totals.collectedPrincipal)} · I ${inr(totals.collectedInterest)}`,
              icon: ArrowDownLeft,
              tone: "good" as const,
            },
            {
              label: "Outstanding",
              value: totals.balance,
              sub: `P ${inr(totals.balancePrincipal)} · I ${inr(totals.balanceInterest)}`,
              icon: Clock,
              tone: "neutral" as const,
            },
            {
              label: "Overdue now",
              value: totals.overdue,
              sub: counts["Due soon"] > 0 ? `${counts["Due soon"]} due in 7 days` : "",
              icon: AlertTriangle,
              tone: totals.overdue > 0 ? ("warn" as const) : ("calm" as const),
            },
          ].map(({ label, value, sub, icon: Icon, tone }) => (
            <div
              key={label}
              className={`rounded-2xl border p-3.5 shadow-sm sm:p-4 ${
                tone === "warn"
                  ? "border-accent bg-accent/20"
                  : tone === "calm"
                    ? "border-border/80 bg-muted/40"
                    : "border-border/80 bg-card"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  {label}
                </p>
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    tone === "warn"
                      ? "text-destructive"
                      : tone === "good"
                        ? "text-primary"
                        : "text-muted-foreground/70"
                  }`}
                />
              </div>
              <p
                className={`mt-1.5 font-display text-xl tabular-nums sm:text-2xl ${
                  tone === "warn" ? "text-destructive" : "text-foreground"
                }`}
              >
                {inr(Number(value))}
              </p>
              {sub && (
                <p className="mt-0.5 text-[10px] tabular-nums text-muted-foreground sm:text-[11px]">
                  {sub}
                </p>
              )}
            </div>
          ))}
        </section>

        {showAllFirms && (
          <AllFirmsSummary
            data={data}
            activeFirmId={firm.id}
            onSelectFirm={(id) => {
              switchFirm(id);
              setShowAllFirms(false);
            }}
          />
        )}

        {showCollectionSheet && (
          <CollectionSheet
            data={data}
            onClose={() => setShowCollectionSheet(false)}
            onMarkPaid={({ firmId, loanId, amount }) => {
              setSelectedFirm(firmId);
              setShowCollectionSheet(false);
              openPay(loanId, { amount, note: "" });
            }}
          />
        )}

        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg sm:text-xl">{firm.name} customers and loans</h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-expanded={showCollectionSheet}
                onClick={() => {
                  setShowAllFirms(false);
                  setShowCollectionSheet((v) => !v);
                }}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                  showCollectionSheet
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-accent bg-accent/20 text-foreground hover:bg-accent/35"
                }`}
              >
                <CalendarCheck2 className="h-3 w-3" />
                {showCollectionSheet ? "Hide today" : "Today’s sheet"}
              </button>
              <button
                type="button"
                aria-expanded={showAllFirms}
                onClick={() => {
                  setShowCollectionSheet(false);
                  setShowAllFirms((v) => !v);
                }}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                  showAllFirms
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-input bg-card hover:bg-muted"
                }`}
              >
                <Building2 className="h-3 w-3" />
                {showAllFirms ? "Hide all firms" : "All firms"}
              </button>
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                {counts.All} total
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            <button
              onClick={() => setPanel("customer")}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              Customer
            </button>
            <button
              onClick={() => {
                setLoanFor("");
                setPanel("loan");
              }}
              disabled={!firmData.customers.length}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-accent-foreground shadow-sm transition-opacity hover:opacity-90 disabled:opacity-45"
            >
              <Plus className="h-4 w-4" />
              Loan
            </button>
            <button
              onClick={() => {
                setImportNotice("");
                setPanel("import");
              }}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-input bg-card px-4 py-2 text-sm font-medium transition-colors hover:bg-muted"
            >
              <Upload className="h-4 w-4 text-muted-foreground" />
              Import
            </button>
            <button
              onClick={() => {
                setImportNotice("");
                setPanel("scan");
              }}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-primary/40 bg-primary/5 px-4 py-2 text-sm font-medium text-primary transition-colors hover:bg-primary/10"
            >
              <Camera className="h-4 w-4" />
              Scan Page
            </button>
            <button
              onClick={() =>
                void exportAllCustomers(
                  firmData.customers,
                  firmData.loans,
                  firmData.repayments,
                  firm.name,
                )
              }
              disabled={!firmData.customers.length}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-input bg-card px-4 py-2 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-45"
            >
              <FileSpreadsheet className="h-4 w-4 text-muted-foreground" />
              Export Excel
            </button>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                placeholder="Search name, page ref, phone, guarantor…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-xl border border-input bg-card py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>
            <div className="flex items-center gap-2">
              <label className="flex flex-1 items-center gap-2 text-xs text-muted-foreground sm:flex-none">
                <span className="shrink-0">Sort</span>
                <select
                  value={sort}
                  onChange={(e) => {
                    const f = e.target.value as SortField;
                    setSort(f);
                    setDir(f === "name" ? "asc" : "desc");
                  }}
                  className="w-full rounded-xl border border-input bg-card px-2.5 py-2 text-sm text-foreground sm:w-auto"
                >
                  {SORT_FIELDS.map((f) => (
                    <option key={f} value={f}>
                      {SORT_LABELS[f]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                onClick={() => setDir(dir === "asc" ? "desc" : "asc")}
                aria-label={dir === "asc" ? "Switch to highest first" : "Switch to lowest first"}
                title={
                  dir === "asc"
                    ? "Lowest first — click for highest first"
                    : "Highest first — click for lowest first"
                }
                className="shrink-0 rounded-xl border border-input bg-card px-3 py-2 text-xs font-medium transition-colors hover:bg-muted sm:text-sm"
              >
                {dir === "asc" ? "↑ A–Z" : "↓ Z–A"}
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {STATUS_FILTERS.map((f) => {
            const on = filter === f;
            return (
              <button
                key={f}
                onClick={() => setFilter(f)}
                aria-pressed={on}
                className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors sm:px-3 sm:py-1.5 sm:text-sm ${on ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card hover:bg-muted"}`}
              >
                {f}
                <span className={`ml-1 text-xs ${on ? "opacity-80" : "text-muted-foreground"}`}>
                  {counts[f]}
                </span>
              </button>
            );
          })}
          {filter !== "All" && (
            <button
              onClick={() => setFilter("All")}
              className="ml-auto shrink-0 text-xs font-medium text-muted-foreground underline sm:text-sm"
            >
              Show all
            </button>
          )}
        </div>

        {importNotice && (
          <div
            role="status"
            className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm"
          >
            <span>{importNotice}</span>
            <button
              type="button"
              onClick={() => setImportNotice("")}
              className="text-xs text-muted-foreground underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {panel === "import" && (
          <CustomerImportPanel
            key={firm.id}
            firmId={firm.id}
            firmName={firm.name}
            existingCustomers={firmData.customers}
            existingLoans={firmData.loans}
            onImported={async (message) => {
              setBackup(null);
              setPanel("");
              setImportNotice(message);
              await refresh();
            }}
            onCancel={() => setPanel("")}
            onOpenScan={() => setPanel("scan")}
          />
        )}

        {panel === "scan" && (
          <LedgerScanPanel
            key={firm.id}
            firmId={firm.id}
            firmName={firm.name}
            onImported={async (message) => {
              setBackup(null);
              setPanel("");
              setImportNotice(message);
              await refresh();
            }}
            onCancel={() => setPanel("")}
          />
        )}

        {panel === "customer" && (
          <form
            className="mt-4 grid gap-3 rounded-xl border bg-card p-5 md:grid-cols-3"
            onSubmit={(e) => {
              const g = form(e);
              run.mutate(() =>
                saveCustomer({
                  firm_id: firm.id,
                  data: readCustomerForm(g),
                }),
              );
            }}
          >
            <div className="md:col-span-3">
              <h3 className="font-display text-lg">Add customer</h3>
              <p className="text-xs text-muted-foreground">
                Only Name is required. Add page ref, alternate phone, ID ref, guarantor, or notes as
                needed.
              </p>
            </div>
            <CustomerFormFields />
            <div className="flex gap-2 md:col-span-3">
              <button
                disabled={run.isPending}
                className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
              >
                Save customer
              </button>
              <button
                type="button"
                onClick={() => setPanel("")}
                className="text-sm text-muted-foreground"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {panel === "loan" && (
          <AddLoanPanel
            key={`${firm.id}:${loanFor}`}
            customers={firmData.customers}
            defaultCustomerId={loanFor}
            busy={run.isPending}
            onCancel={() => setPanel("")}
            onSubmit={(payload) => {
              const customer = byId.get(payload.customer_id);
              run.mutate(async () => {
                const res = await saveLoan({
                  firm_id: firm.id,
                  data: {
                    customer_id: payload.customer_id,
                    principal: payload.principal,
                    annual_rate: payload.annual_rate,
                    months: payload.months,
                    start_date: payload.start_date,
                    page_ref: payload.page_ref,
                    collateral_note: payload.collateral_note,
                  },
                  emis_paid: payload.emis_paid,
                });
                if (res.repaymentsAdded > 0) {
                  setImportNotice(
                    `Saved loan for ${customer?.name ?? "customer"} with ${res.repaymentsAdded} backdated EMI payment${res.repaymentsAdded === 1 ? "" : "s"} recorded.`,
                  );
                }
              });
            }}
          />
        )}
        {run.isError && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {run.error instanceof Error ? run.error.message : "Could not save. Please try again."}
          </p>
        )}

        {lastPayment && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm"
          >
            <div className="min-w-0">
              <p className="font-medium">
                Saved {inr(lastPayment.amount)} from {lastPayment.customerName} on{" "}
                {lastPayment.paidOn}
                {lastPayment.receiptNo ? (
                  <span className="ml-1.5 rounded border bg-card px-1.5 py-0.5 text-[10px] font-semibold">
                    #{lastPayment.receiptNo}
                  </span>
                ) : null}
              </p>
              <p className="text-xs text-muted-foreground">
                {PAYMENT_MODE_LABELS[lastPayment.paymentMode]}
                {lastPayment.lateFee > 0 ? ` · Late fee ${inr(lastPayment.lateFee)}` : ""}
                {lastPayment.waiver > 0 ? ` · Waiver ${inr(lastPayment.waiver)}` : ""} · Balance:{" "}
                {lastPayment.balanceAfter <= 0 ? "₹0 (Closed)" : inr(lastPayment.balanceAfter)}
                {lastPayment.note ? ` · ${lastPayment.note}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(() => {
                const receiptData: ReceiptData = {
                  firmName: firm.name,
                  receiptNo: lastPayment.receiptNo,
                  customerName: lastPayment.customerName,
                  customerPhone: lastPayment.phone,
                  pageRef: lastPayment.pageRef,
                  paidOn: lastPayment.paidOn,
                  amount: lastPayment.amount,
                  lateFee: lastPayment.lateFee,
                  waiver: lastPayment.waiver,
                  paymentMode: lastPayment.paymentMode,
                  balanceAfter: lastPayment.balanceAfter,
                  note: lastPayment.note,
                };
                const waUrl = whatsappReceiptUrl({
                  phone: lastPayment.phone,
                  firmName: firm.name,
                  customerName: lastPayment.customerName,
                  amount: lastPayment.amount,
                  paidOn: lastPayment.paidOn,
                  balance: lastPayment.balanceAfter,
                  note: lastPayment.note,
                  receiptNo: lastPayment.receiptNo,
                  paymentMode: lastPayment.paymentMode,
                  lateFee: lastPayment.lateFee,
                  waiver: lastPayment.waiver,
                  pageRef: lastPayment.pageRef,
                });
                return (
                  <>
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        WhatsApp
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => void downloadOrShareReceipt(receiptData, true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      Receipt PNG
                    </button>
                    <button
                      type="button"
                      onClick={() => printReceipt(receiptData)}
                      className="inline-flex items-center gap-1 rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      PDF
                    </button>
                  </>
                );
              })()}
              <button
                type="button"
                disabled={run.isPending}
                onClick={() => {
                  const undoId = lastPayment.id;
                  run.mutate(async () => {
                    await deleteRepayment({ firm_id: firm.id, id: undoId });
                    setLastPayment(null);
                  });
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Undo
              </button>
              <button
                type="button"
                onClick={() => setLastPayment(null)}
                className="text-xs text-muted-foreground underline"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {editingCustomer && (
          <section className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-lg">Edit customer — {editingCustomer.name}</h3>
              <button
                type="button"
                onClick={() => {
                  setEditingCustomer(null);
                  setConfirmDeleteCustomer(false);
                }}
                className="text-xs text-muted-foreground underline"
              >
                Cancel
              </button>
            </div>
            <form
              key={editingCustomer.id}
              className="mt-3 grid gap-3 md:grid-cols-3"
              onSubmit={(e) => {
                const g = form(e);
                const id = editingCustomer.id;
                run.mutate(() =>
                  updateCustomer({
                    firm_id: firm.id,
                    id,
                    data: readCustomerForm(g),
                  }),
                );
              }}
            >
              <CustomerFormFields defaults={editingCustomer} />
              <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-3">
                <button
                  disabled={run.isPending}
                  className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
                >
                  Save changes
                </button>
                {confirmDeleteCustomer ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-1.5 text-xs">
                    <span className="text-destructive">
                      Delete customer, all their loans &amp; payments?
                    </span>
                    <button
                      type="button"
                      disabled={run.isPending}
                      onClick={() => {
                        const id = editingCustomer.id;
                        run.mutate(() => deleteCustomer({ firm_id: firm.id, id }));
                      }}
                      className="rounded-md bg-destructive px-2.5 py-1 font-medium text-destructive-foreground"
                    >
                      Yes, delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteCustomer(false)}
                      className="underline"
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteCustomer(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-destructive/30 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/5"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete customer
                  </button>
                )}
              </div>
            </form>
          </section>
        )}

        {activePayLoan && (
          <PaymentFormPanel
            key={`${activePayLoan.loan.id}:${payPreset?.amount ?? "emi"}:${payPreset?.note ?? ""}`}
            title={`${payPreset?.note === "Full settlement" ? "Settle loan" : "Record payment"} — ${custName(activePayLoan.loan.customer_id)}`}
            subtitle={`EMI ${inr(activePayLoan.s.emi)} · Balance ${inr(activePayLoan.s.balance)}${activePayLoan.s.overdue > 0 ? ` · Overdue ${inr(activePayLoan.s.overdue)}` : ""}`}
            defaultAmount={payPreset?.amount ?? activePayLoan.s.emi}
            defaultReceiptNo={nextReceiptNumber(
              firm.name,
              firmData.repayments,
              new Date().toISOString().slice(0, 10),
            )}
            defaultNote={payPreset?.note ?? ""}
            settleBalance={activePayLoan.s.balance}
            submitLabel={
              payPreset?.note === "Full settlement" ? "Confirm settlement" : "Save payment"
            }
            busy={run.isPending}
            onCancel={() => {
              setPayFor(null);
              setPayPreset(null);
            }}
            onSubmit={(payload) => {
              const cust = byId.get(activePayLoan.loan.customer_id);
              const totalCredit = payload.amount + payload.waiver;
              const balanceAfter = Math.max(0, activePayLoan.s.balance - totalCredit);
              run.mutate(async () => {
                const res = await savePayment({
                  firm_id: firm.id,
                  data: {
                    loan_id: activePayLoan.loan.id,
                    amount: payload.amount,
                    paid_on: payload.paid_on,
                    note: payload.note,
                    payment_mode: payload.payment_mode,
                    receipt_no: payload.receipt_no,
                    late_fee: payload.late_fee > 0 ? payload.late_fee : null,
                    waiver: payload.waiver > 0 ? payload.waiver : null,
                  },
                });
                setLastPayment({
                  id: res.id,
                  loanId: activePayLoan.loan.id,
                  customerName: cust?.name ?? "Customer",
                  phone: cust?.phone ?? null,
                  pageRef: activePayLoan.loan.page_ref || cust?.page_ref || null,
                  receiptNo: res.receipt_no,
                  paymentMode: payload.payment_mode,
                  amount: payload.amount,
                  lateFee: payload.late_fee,
                  waiver: payload.waiver,
                  paidOn: payload.paid_on,
                  balanceAfter,
                  note: payload.note,
                });
              });
            }}
          />
        )}

        {activeHistoryLoan && (
          <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-lg">
                  {custName(activeHistoryLoan.loan.customer_id)}
                  {(activeHistoryLoan.loan.page_ref ||
                    byId.get(activeHistoryLoan.loan.customer_id)?.page_ref) && (
                    <span className="ml-2 rounded border bg-muted px-1.5 py-0.5 font-sans text-[10px] font-medium text-muted-foreground">
                      Ref:{" "}
                      {activeHistoryLoan.loan.page_ref ||
                        byId.get(activeHistoryLoan.loan.customer_id)?.page_ref}
                    </span>
                  )}
                </h3>
                <p className="text-xs tabular-nums text-muted-foreground">
                  Principal {inr(activeHistoryLoan.split.totalPrincipal)} · Interest{" "}
                  {inr(activeHistoryLoan.split.totalInterest)} · Credited{" "}
                  {inr(activeHistoryLoan.s.paid)} (P {inr(activeHistoryLoan.split.paidPrincipal)} ·
                  I {inr(activeHistoryLoan.split.paidInterest)}) · Balance{" "}
                  {inr(activeHistoryLoan.s.balance)}
                </p>
                {activeHistoryLoan.loan.collateral_note && (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Item: {activeHistoryLoan.loan.collateral_note}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setHistoryFor(null);
                  setEditingPayment(null);
                  setConfirmDeleteLoan(null);
                }}
                className="text-xs text-muted-foreground underline"
              >
                Close
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 border-b pb-2">
              {(
                [
                  ["payments", `Payments (${activeHistoryPayments.length})`],
                  ["schedule", "EMI Schedule"],
                  ["edit", "Edit Loan"],
                ] as const
              ).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setHistoryTab(tab);
                    setEditingPayment(null);
                    setConfirmDeleteLoan(null);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    historyTab === tab
                      ? "bg-primary text-primary-foreground"
                      : "border bg-background hover:bg-muted"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {historyTab === "payments" && (
              <div className="space-y-3">
                {editingPayment && editingPayment.loan_id === activeHistoryLoan.loan.id && (
                  <PaymentFormPanel
                    key={editingPayment.id}
                    title={`Edit payment ${editingPayment.receipt_no ? `#${editingPayment.receipt_no}` : ""}`}
                    subtitle={`Originally recorded on ${editingPayment.paid_on}`}
                    defaultAmount={Number(editingPayment.amount)}
                    defaultDate={editingPayment.paid_on}
                    defaultMode={editingPayment.payment_mode}
                    defaultReceiptNo={editingPayment.receipt_no}
                    defaultLateFee={editingPayment.late_fee}
                    defaultWaiver={editingPayment.waiver}
                    defaultNote={editingPayment.note}
                    submitLabel="Save payment changes"
                    busy={run.isPending}
                    onCancel={() => setEditingPayment(null)}
                    onSubmit={(payload) => {
                      const paymentId = editingPayment.id;
                      const loanId = editingPayment.loan_id;
                      run.mutate(async () => {
                        await updateRepayment({
                          firm_id: firm.id,
                          id: paymentId,
                          data: {
                            loan_id: loanId,
                            amount: payload.amount,
                            paid_on: payload.paid_on,
                            note: payload.note,
                            payment_mode: payload.payment_mode,
                            receipt_no: payload.receipt_no,
                            late_fee: payload.late_fee > 0 ? payload.late_fee : null,
                            waiver: payload.waiver > 0 ? payload.waiver : null,
                          },
                        });
                        setEditingPayment(null);
                      });
                    }}
                  />
                )}

                {activeHistoryPayments.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No payments recorded yet.</p>
                ) : (
                  <ul className="divide-y rounded-xl border bg-background">
                    {activeHistoryPayments.map((p) => {
                      const cust = byId.get(activeHistoryLoan.loan.customer_id);
                      const receiptData: ReceiptData = {
                        firmName: firm.name,
                        receiptNo: p.receipt_no,
                        customerName: cust?.name ?? "Customer",
                        customerPhone: cust?.phone,
                        pageRef: activeHistoryLoan.loan.page_ref || cust?.page_ref || null,
                        paidOn: p.paid_on,
                        amount: Number(p.amount),
                        lateFee: p.late_fee,
                        waiver: p.waiver,
                        paymentMode: p.payment_mode,
                        balanceAfter: activeHistoryLoan.s.balance,
                        note: p.note,
                      };
                      const waUrl = whatsappReceiptUrl({
                        phone: cust?.phone,
                        firmName: firm.name,
                        customerName: cust?.name ?? "Customer",
                        amount: Number(p.amount),
                        paidOn: p.paid_on,
                        balance: activeHistoryLoan.s.balance,
                        note: p.note,
                        receiptNo: p.receipt_no,
                        paymentMode: p.payment_mode,
                        lateFee: p.late_fee,
                        waiver: p.waiver,
                        pageRef: activeHistoryLoan.loan.page_ref || cust?.page_ref || null,
                      });
                      return (
                        <li
                          key={p.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="font-medium tabular-nums">
                              {inr(Number(p.amount))}{" "}
                              <span className="text-xs font-normal text-muted-foreground">
                                on {p.paid_on}
                              </span>
                              {p.receipt_no && (
                                <span className="ml-1.5 rounded border bg-muted px-1 py-0.5 text-[10px] font-medium">
                                  #{p.receipt_no}
                                </span>
                              )}
                              {p.payment_mode && (
                                <span className="ml-1 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                                  {PAYMENT_MODE_LABELS[p.payment_mode]}
                                </span>
                              )}
                            </p>
                            {((p.late_fee ?? 0) > 0 || (p.waiver ?? 0) > 0 || p.note) && (
                              <p className="truncate text-xs text-muted-foreground">
                                {[
                                  (p.late_fee ?? 0) > 0
                                    ? `Late fee ${inr(Number(p.late_fee))}`
                                    : "",
                                  (p.waiver ?? 0) > 0 ? `Waiver ${inr(Number(p.waiver))}` : "",
                                  p.note ?? "",
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-1">
                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label="WhatsApp receipt"
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300"
                              >
                                <MessageCircle className="h-3 w-3" />
                                WA
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => void downloadOrShareReceipt(receiptData, true)}
                              title="Share or save PNG receipt"
                              className="inline-flex items-center gap-1 rounded-lg border border-input px-2 py-1 text-xs hover:bg-muted"
                            >
                              <Share2 className="h-3 w-3" />
                              PNG
                            </button>
                            <button
                              type="button"
                              onClick={() => printReceipt(receiptData)}
                              title="Print or save PDF receipt"
                              className="inline-flex items-center gap-1 rounded-lg border border-input px-2 py-1 text-xs hover:bg-muted"
                            >
                              <Printer className="h-3 w-3" />
                              PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingPayment(p)}
                              className="inline-flex items-center gap-1 rounded-lg border border-input px-2 py-1 text-xs hover:bg-muted"
                            >
                              <Pencil className="h-3 w-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={run.isPending}
                              onClick={() => {
                                run.mutate(() => deleteRepayment({ firm_id: firm.id, id: p.id }));
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-input px-2 py-1 text-xs hover:bg-muted disabled:opacity-50"
                            >
                              <Undo2 className="h-3 w-3" />
                              Undo
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {historyTab === "schedule" && (
              <EmiScheduleView
                rows={buildEmiSchedule(
                  {
                    ...activeHistoryLoan.loan,
                    principal: Number(activeHistoryLoan.loan.principal),
                    annual_rate: Number(activeHistoryLoan.loan.annual_rate),
                  },
                  activeHistoryPayments.map((p) => ({
                    amount: Number(p.amount),
                    waiver: p.waiver,
                    paid_on: p.paid_on,
                  })),
                )}
              />
            )}

            {historyTab === "edit" && (
              <div className="space-y-4">
                <EditLoanPanel
                  loan={activeHistoryLoan.loan}
                  busy={run.isPending}
                  onSave={(payload) => {
                    const loanId = activeHistoryLoan.loan.id;
                    run.mutate(() => updateLoan({ firm_id: firm.id, id: loanId, data: payload }));
                  }}
                />
                <div className="border-t pt-3">
                  {confirmDeleteLoan === activeHistoryLoan.loan.id ? (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs">
                      <span className="text-destructive">Delete loan &amp; all payments?</span>
                      <button
                        type="button"
                        disabled={run.isPending}
                        onClick={() => {
                          const loanId = activeHistoryLoan.loan.id;
                          run.mutate(() => deleteLoan({ firm_id: firm.id, id: loanId }));
                        }}
                        className="rounded bg-destructive px-2.5 py-1 font-medium text-destructive-foreground"
                      >
                        Yes, delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteLoan(null)}
                        className="underline"
                      >
                        Keep
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteLoan(activeHistoryLoan.loan.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-destructive/30 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/5"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete loan
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {filter === "No loan" && (
          <section className="mt-4 rounded-xl border bg-card p-5">
            <h2 className="font-display text-lg">Customers with no loan</h2>
            {loanFree.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                {search.trim()
                  ? `No customers match “${search.trim()}”.`
                  : "Everyone already has a loan."}
              </p>
            ) : (
              <LoanFreeCustomerCards
                customers={loanFree}
                onAddLoan={(customerId) => {
                  setLoanFor(customerId);
                  setPanel("loan");
                }}
                onEdit={(c) => openEdit(c)}
              />
            )}
          </section>
        )}

        {filter !== "No loan" && (
          <>
            <CustomerCardList
              rows={cardRows}
              firmName={firm.name}
              emptyMessage={
                search.trim()
                  ? `No customers match “${search.trim()}”.`
                  : filter === "All"
                    ? "No loans yet. Add a customer, then a loan."
                    : `No ${filter.toLowerCase()} customers.`
              }
              onPay={(loanId) => openPay(loanId)}
              onSettle={(loanId, balance) =>
                openPay(loanId, { amount: Math.round(balance), note: "Full settlement" })
              }
              onEdit={(c) => openEdit(c)}
              onHistory={(loanId) => openHistory(loanId)}
              onExcel={(row) => triggerExportStatement(row.loan)}
            />

            <section className="mt-4 hidden overflow-x-auto rounded-xl border bg-card md:block">
              <table className="w-full text-sm">
                <thead className="bg-muted text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    {[
                      "Customer",
                      "Status",
                      "Amount",
                      "EMI",
                      "Paid",
                      "Balance",
                      "Overdue",
                      "Actions",
                    ].map((h) => (
                      <th key={h} className="px-3.5 py-3">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">
                        {search.trim()
                          ? `No customers match “${search.trim()}”.`
                          : filter === "All"
                            ? "No loans yet. Add a customer, then a loan."
                            : `No ${filter.toLowerCase()} customers.`}
                      </td>
                    </tr>
                  )}
                  {rows.map(({ loan, s, split, status: rowStatus, nextDue, customer }) => {
                    const tel = callHref(customer.phone);
                    const wa = whatsappReminderUrl({
                      phone: customer.phone,
                      firmName: firm.name,
                      customerName: customer.name,
                      emi: s.emi,
                      overdue: s.overdue,
                      balance: s.balance,
                      nextDue,
                    });
                    return (
                      <tr key={loan.id} className="border-t align-top">
                        <td className="px-3.5 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium">{customer.name}</span>
                            {(loan.page_ref || customer.page_ref) && (
                              <span className="rounded border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground/80">
                                Ref: {loan.page_ref || customer.page_ref}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            from {loan.start_date} · {Number(loan.annual_rate)}% · {loan.months} mo
                          </div>
                          {loan.collateral_note && (
                            <div className="text-[11px] text-muted-foreground">
                              Item: {loan.collateral_note}
                            </div>
                          )}
                          {nextDue && rowStatus !== "Closed" && (
                            <div className="text-[11px] text-foreground/75">
                              Next due: {nextDue}
                            </div>
                          )}
                          {(customer.alt_phone || customer.guarantor_name || customer.id_proof) && (
                            <div className="mt-0.5 text-[10px] text-muted-foreground">
                              {[
                                customer.alt_phone ? `Alt: ${customer.alt_phone}` : "",
                                customer.id_proof ? `ID: ${customer.id_proof}` : "",
                                customer.guarantor_name
                                  ? `Guarantor: ${customer.guarantor_name}${customer.guarantor_phone ? ` (${customer.guarantor_phone})` : ""}`
                                  : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-3">
                          <span
                            className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClass(rowStatus)}`}
                          >
                            {rowStatus}
                          </span>
                        </td>
                        <td className="px-3.5 py-3 tabular-nums">{inr(Number(loan.principal))}</td>
                        <td className="px-3.5 py-3 tabular-nums">{inr(s.emi)}</td>
                        <td className="px-3.5 py-3 tabular-nums">
                          <div>{inr(s.paid)}</div>
                          <div className="text-[10px] text-muted-foreground">
                            P {inr(split.paidPrincipal)} · I {inr(split.paidInterest)}
                          </div>
                        </td>
                        <td className="px-3.5 py-3 tabular-nums">
                          {s.balance <= 0 ? (
                            <span className="text-muted-foreground">₹0</span>
                          ) : (
                            <>
                              <div>{inr(s.balance)}</div>
                              <div className="text-[10px] text-muted-foreground">
                                P {inr(split.balancePrincipal)} · I {inr(split.balanceInterest)}
                              </div>
                            </>
                          )}
                        </td>
                        <td
                          className={`px-3.5 py-3 tabular-nums ${s.overdue > 0 ? "font-semibold text-destructive" : "text-muted-foreground"}`}
                        >
                          {inr(s.overdue)}
                        </td>
                        <td className="px-3.5 py-3">
                          <div className="flex flex-wrap items-center justify-end gap-1">
                            {s.balance > 0 && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openPay(loan.id)}
                                  className="rounded-lg bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground"
                                >
                                  Pay
                                </button>
                                <button
                                  type="button"
                                  title="Settle remaining balance"
                                  onClick={() =>
                                    openPay(loan.id, {
                                      amount: Math.round(s.balance),
                                      note: "Full settlement",
                                    })
                                  }
                                  className="rounded-lg border border-primary/30 bg-primary/5 px-2 py-1 text-xs font-medium text-primary"
                                >
                                  Settle
                                </button>
                              </>
                            )}
                            {tel && (
                              <a
                                href={tel}
                                title={`Call ${customer.name}`}
                                aria-label={`Call ${customer.name}`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border hover:bg-muted"
                              >
                                <Phone className="h-3.5 w-3.5 text-primary" />
                              </a>
                            )}
                            {wa && (
                              <a
                                href={wa}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`WhatsApp reminder to ${customer.name}`}
                                aria-label={`WhatsApp ${customer.name}`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                              </a>
                            )}
                            <button
                              type="button"
                              title="Payment history & undo"
                              aria-label={`History for ${customer.name}`}
                              onClick={() => openHistory(loan.id)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border hover:bg-muted"
                            >
                              <History className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Edit customer"
                              aria-label={`Edit ${customer.name}`}
                              onClick={() => openEdit(customer)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border hover:bg-muted"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Download Excel statement"
                              aria-label={`Excel statement for ${customer.name}`}
                              onClick={() => triggerExportStatement(loan)}
                              className="rounded-lg border px-2 py-1 text-xs hover:bg-muted"
                            >
                              Excel
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
