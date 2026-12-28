import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import {
  queryOptions,
  useQueryClient,
  useQueryErrorResetBoundary,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { BarChart3, MessageCircle, Phone, Users } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { CloudAuthBar } from "@/components/cloud-auth-bar";
import { ExpensesCashPanel } from "@/components/expenses-panel";
import { callHref, whatsappReminderUrl } from "@/lib/contact";
import { useFirebaseAuth } from "@/lib/firebase-auth";
import {
  addExpenseRecord,
  deleteExpenseRecord,
  getActiveLedger,
  setFirmOpeningCashRecord,
} from "@/lib/ledger-store";
import { localDate, prepareReports, type Reports } from "@/lib/reports";
import { downloadReport, reportExcel } from "@/lib/report-excel";
import { inr } from "@/lib/emi";

const dataQuery = queryOptions({ queryKey: ["ledger"], queryFn: () => getActiveLedger() });
export const Route = createFileRoute("/_authenticated/reports")({
  validateSearch: z.object({
    firm: z.string().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
  }),
  head: () => ({
    meta: [
      { title: "Ledger and reports — Rameshwari Financiers" },
      {
        name: "description",
        content: "Firm-wise lending, collections and overdue reports saved on your device.",
      },
      { property: "og:title", content: "Ledger and reports — Rameshwari Financiers" },
      {
        property: "og:description",
        content: "Firm-wise lending, collections and overdue reports saved on your device.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(dataQuery),
  component: ReportsPage,
  errorComponent: ReportsErrorComponent,
  notFoundComponent: () => <p className="p-8">Report not found.</p>,
});

function ReportsErrorComponent({ reset }: { reset: () => void }) {
  const router = useRouter();
  const boundary = useQueryErrorResetBoundary();
  return (
    <div className="p-8">
      <p role="alert">Your device records couldn’t load. Nothing has changed.</p>
      <button
        className="mt-4 underline"
        onClick={async () => {
          boundary.reset();
          await router.invalidate();
          reset();
        }}
      >
        Try again
      </button>
      <Link to="/dashboard" className="ml-4 underline">
        Back to customers
      </Link>
    </div>
  );
}

const control = "rounded-lg border border-input bg-card px-3 py-2 text-sm";

function ExcelButton({ report }: { report: Reports }) {
  const [prepared, setPrepared] = useState<{ blob: Blob; report: Reports } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const currentBlob = prepared && prepared.report === report ? prepared.blob : null;
  return (
    <div>
      {currentBlob ? (
        <button className={control} onClick={() => downloadReport(currentBlob, report)}>
          Download reports (Excel)
        </button>
      ) : (
        <button
          className={control}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              const blob = await reportExcel(report);
              setPrepared({ blob, report });
            } catch {
              setError("Could not prepare Excel. Please try again.");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Preparing Excel…" : "Prepare reports (Excel)"}
        </button>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function ReportTable({
  title,
  headers,
  rows,
  empty,
}: {
  title: string;
  headers: string[];
  rows: (string | number | React.ReactNode)[][];
  empty: string;
}) {
  return (
    <section className="mt-6 min-w-0 rounded-xl border bg-card">
      <h2 className="px-4 py-4 font-display text-xl">{title}</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted text-xs uppercase text-muted-foreground">
            <tr>
              {headers.map((h) => (
                <th key={h} className="whitespace-nowrap px-4 py-3">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((r, i) => (
                <tr key={i} className="border-t">
                  {r.map((v, j) => (
                    <td key={j} className="px-4 py-3">
                      {v}
                    </td>
                  ))}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={headers.length} className="px-4 py-8 text-muted-foreground">
                  {empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ReportsPage() {
  const { data } = useSuspenseQuery(dataQuery);
  const { user } = useFirebaseAuth();
  const qc = useQueryClient();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const firm = data.firms.find((f) => f.id === search.firm) ?? data.firms[0];
  const today = localDate();
  const from = search.from ?? `${today.slice(0, 7)}-01`;
  const to = search.to ?? today;
  if (!firm) {
    return (
      <main className="mx-auto max-w-xl p-8">
        <CloudAuthBar />
        <h1 className="font-display text-2xl">Set up your firms first</h1>
        <Link to="/dashboard" className="mt-4 block underline">
          Back to customers
        </Link>
      </main>
    );
  }
  let report: Reports | undefined;
  let error = "";
  try {
    report = prepareReports(data, firm.id, from, to);
  } catch (e) {
    error = e instanceof Error ? e.message : "Could not prepare reports.";
  }
  return (
    <div className="min-h-screen bg-background">
      <header className="bg-primary text-primary-foreground shadow-sm">
        <div className="mx-auto max-w-6xl px-4 pb-3 pt-4">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <div className="min-w-0">
              <h1 className="truncate font-display text-xl sm:text-2xl">Rameshwari Financiers</h1>
              <p className="text-xs opacity-75">
                {firm.name} · {user ? "Cloud-synced reports" : "Device-only reports"}
              </p>
            </div>
            <select
              aria-label="Firm"
              value={firm.id}
              onChange={(e) => void navigate({ search: { ...search, firm: e.target.value } })}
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
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary-foreground/10 px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary-foreground/20 sm:text-sm"
            >
              <Users className="h-3.5 w-3.5" />
              Customers
            </Link>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-foreground sm:text-sm">
              <BarChart3 className="h-3.5 w-3.5" />
              Reports
            </span>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-4 px-4 py-4 sm:py-6">
        <CloudAuthBar />
        <form
          key={`${firm.id}:${from}:${to}`}
          className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void navigate({
              search: {
                firm: String(f.get("firm")),
                from: String(f.get("from")),
                to: String(f.get("to")),
              },
            });
          }}
        >
          <label className="grid min-w-0 gap-1 text-sm max-sm:w-full">
            Firm
            <select
              name="firm"
              defaultValue={firm.id}
              className={control}
              onChange={(e) => void navigate({ search: { ...search, firm: e.target.value } })}
            >
              {data.firms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-sm max-sm:w-full">
            From
            <input
              name="from"
              aria-label="From"
              type="date"
              defaultValue={from}
              required
              className={control}
            />
          </label>
          <label className="grid min-w-0 gap-1 text-sm max-sm:w-full">
            Through
            <input
              name="to"
              aria-label="Through"
              type="date"
              defaultValue={to}
              required
              className={control}
            />
          </label>
          <button className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground max-sm:w-full">
            Apply dates
          </button>
        </form>
        {error && (
          <p role="alert" className="mt-4 text-destructive">
            {error}
          </p>
        )}
        {report && (
          <>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                {firm.name} · Activity {from} to {to}. Balances and overdue as of {to}.
              </p>
              <ExcelButton report={report} />
            </div>
            <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
              {[
                { label: "Lent in period", value: report.totals.lent, sub: "" },
                {
                  label: "Collected in period",
                  value: report.totals.collected,
                  sub: `P ${inr(report.split.collectedPrincipal)} · I ${inr(report.split.collectedInterest)}`,
                },
                {
                  label: "Outstanding as of end",
                  value: report.totals.balance,
                  sub: `P ${inr(report.split.balancePrincipal)} · I ${inr(report.split.balanceInterest)}`,
                },
                { label: "Overdue as of end", value: report.totals.overdue, sub: "" },
              ].map(({ label, value, sub }) => (
                <div key={label} className="min-w-0 rounded-xl border bg-card p-4">
                  <p className="text-xs text-muted-foreground">{label}</p>
                  <p className="mt-2 break-words font-display text-xl tabular-nums sm:text-2xl">
                    {inr(Number(value))}
                  </p>
                  {sub && (
                    <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">{sub}</p>
                  )}
                </div>
              ))}
            </section>
            <ReportTable
              title="Lending and payment ledger"
              headers={["Date", "Customer", "Type", "Lent", "Collected", "Note", "Loan reference"]}
              rows={report.entries.map((e) => [
                <span key="d" className="whitespace-nowrap">
                  {e.date}
                </span>,
                e.customer,
                e.type,
                inr(e.lent),
                inr(e.collected),
                e.note || "—",
                e.loanId,
              ])}
              empty="No lending or payments in this period."
            />
            <ReportTable
              title="Monthly activity"
              headers={["Month", "Loans issued", "Payments received", "Lent", "Collected"]}
              rows={report.monthly.map((m) => [
                <span key="m" className="whitespace-nowrap">
                  {m.month}
                </span>,
                m.loans,
                m.payments,
                inr(m.lent),
                inr(m.collected),
              ])}
              empty="No activity in this period. Only months with activity are listed."
            />
            <ReportTable
              title="Overdue follow-up"
              headers={[
                "Customer",
                "Action",
                "Phone",
                "Loan start",
                "Monthly EMI",
                "Paid to date",
                "Outstanding",
                "Overdue",
                "Loan reference",
              ]}
              rows={report.overdue.map((r) => {
                const tel = callHref(r.phone);
                const wa = whatsappReminderUrl({
                  phone: r.phone,
                  firmName: firm.name,
                  customerName: r.customer,
                  emi: r.emi,
                  overdue: r.overdue,
                  balance: r.balance,
                  nextDue: r.nextDue,
                });
                return [
                  <div key="c">
                    <div className="font-medium">{r.customer}</div>
                    {r.pageRef && (
                      <div className="text-[11px] text-muted-foreground">Ref: {r.pageRef}</div>
                    )}
                  </div>,
                  tel || wa ? (
                    <div className="flex items-center gap-1.5 whitespace-nowrap">
                      {tel && (
                        <a
                          href={tel}
                          aria-label={`Call ${r.customer}`}
                          className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium hover:bg-muted"
                        >
                          <Phone className="h-3 w-3 text-primary" />
                          Call
                        </a>
                      )}
                      {wa && (
                        <a
                          href={wa}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`WhatsApp ${r.customer}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300"
                        >
                          <MessageCircle className="h-3 w-3" />
                          WhatsApp
                        </a>
                      )}
                    </div>
                  ) : (
                    "—"
                  ),
                  <span key="p" className="whitespace-nowrap">
                    {r.phone || "—"}
                  </span>,
                  <span key="s" className="whitespace-nowrap">
                    {r.start}
                  </span>,
                  inr(r.emi),
                  inr(r.paid),
                  inr(r.balance),
                  inr(r.overdue),
                  r.loanId,
                ];
              })}
              empty="No overdue loans as of the end date."
            />
            <ExpensesCashPanel
              key={`${firm.id}:${report.cashflow.openingCash}`}
              report={report}
              onSaveOpeningCash={async (amount) => {
                await setFirmOpeningCashRecord({ firm_id: firm.id, amount });
                await qc.invalidateQueries({ queryKey: ["ledger"] });
              }}
              onAddExpense={async (payload) => {
                await addExpenseRecord({ firm_id: firm.id, data: payload });
                await qc.invalidateQueries({ queryKey: ["ledger"] });
              }}
              onDeleteExpense={async (id) => {
                await deleteExpenseRecord({ firm_id: firm.id, id });
                await qc.invalidateQueries({ queryKey: ["ledger"] });
              }}
            />
          </>
        )}
        <aside className="mt-6 rounded-xl border bg-muted p-5">
          <h2 className="font-display text-xl">Good ledger habits</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm">
            <li>
              Save a full backup after changes and keep it somewhere private. Excel reports cannot
              restore your ledger.
            </li>
            <li>
              Record every payment with its actual date, payment mode (Cash/UPI/Bank), and receipt
              number.
            </li>
            <li>Review overdue customers regularly, starting with the largest overdue amounts.</li>
            <li>
              Operating profit estimates use proportional flat simple-interest splits plus late fees
              minus expenses and waivers. Verify cash and bank statements independently.
            </li>
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">
            Balances use your flat simple-interest loan terms and payments dated on or before the
            end date. Each firm stays separate.
          </p>
        </aside>
      </main>
    </div>
  );
}
