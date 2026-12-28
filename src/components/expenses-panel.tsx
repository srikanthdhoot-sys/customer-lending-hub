import { Trash2, Wallet } from "lucide-react";
import { useState } from "react";
import {
  EXPENSE_CATEGORIES,
  PAYMENT_MODE_LABELS,
  PAYMENT_MODES,
  type PaymentMode,
} from "@/lib/device-schema";
import { inr } from "@/lib/emi";
import { localDate, type Reports } from "@/lib/reports";

const control = "mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm";

export function ExpensesCashPanel({
  report,
  onSaveOpeningCash,
  onAddExpense,
  onDeleteExpense,
}: {
  report: Reports;
  onSaveOpeningCash: (amount: number | null) => Promise<void>;
  onAddExpense: (payload: {
    amount: number;
    spent_on: string;
    category: string;
    payment_mode: PaymentMode;
    note: string;
  }) => Promise<void>;
  onDeleteExpense: (id: string) => Promise<void>;
}) {
  const [openingInput, setOpeningInput] = useState(
    report.cashflow.openingCash > 0 ? String(report.cashflow.openingCash) : "",
  );
  const [amount, setAmount] = useState("");
  const [spentOn, setSpentOn] = useState(localDate());
  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [mode, setMode] = useState<PaymentMode>("cash");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function runAction(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Wallet className="h-4 w-4 text-primary" />
          <h2 className="font-display text-xl">Cash flow, payment modes &amp; expenses</h2>
        </div>
        <span className="text-xs text-muted-foreground">{report.firm}</span>
      </div>

      <div className="grid grid-cols-2 gap-2.5 text-xs tabular-nums sm:grid-cols-3 md:grid-cols-6">
        {[
          ["Opening cash", report.cashflow.openingCash],
          ["Cash collected", report.cashflow.collectedCash],
          ["UPI collected", report.cashflow.collectedUpi],
          ["Bank collected", report.cashflow.collectedBank],
          ["Late fees", report.cashflow.lateFees],
          ["Waivers", report.cashflow.waivers],
        ].map(([label, val]) => (
          <div key={String(label)} className="rounded-lg border bg-muted/40 p-2.5">
            <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
              {label}
            </span>
            <span className="mt-0.5 block font-display text-base font-semibold">
              {inr(Number(val))}
            </span>
          </div>
        ))}
      </div>

      <div className="grid gap-2.5 sm:grid-cols-3">
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 tabular-nums">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
            Expenses in period
          </p>
          <p className="mt-1 font-display text-xl font-semibold text-destructive">
            {inr(report.cashflow.expensesTotal)}
          </p>
        </div>
        <div className="rounded-xl border bg-background p-3 tabular-nums">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
            Net cash (period)
          </p>
          <p className="mt-1 font-display text-xl font-semibold">
            {inr(report.cashflow.netCashPosition)}
          </p>
          <p className="text-[10px] text-muted-foreground">
            Opening + Collected + Fees − Expenses − Lent
          </p>
        </div>
        <div className="rounded-xl border bg-background p-3 tabular-nums">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
            Est. net operating
          </p>
          <p
            className={`mt-1 font-display text-xl font-semibold ${
              report.cashflow.operatingProfitEst >= 0 ? "text-primary" : "text-destructive"
            }`}
          >
            {inr(report.cashflow.operatingProfitEst)}
          </p>
          <p className="text-[10px] text-muted-foreground">
            Est. Interest + Fees − Expenses − Waivers
          </p>
        </div>
      </div>

      <div className="grid gap-4 border-t pt-4 md:grid-cols-2">
        <form
          className="space-y-2 rounded-lg border bg-background p-3"
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = openingInput.trim() === "" ? null : Number(openingInput);
            if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0)) {
              setError("Opening cash must be 0 or greater.");
              return;
            }
            void runAction(() => onSaveOpeningCash(parsed));
          }}
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Opening cash balance ({report.firm})
          </p>
          <div className="flex items-end gap-2">
            <label className="flex-1 text-xs">
              Amount (₹)
              <input
                type="number"
                min="0"
                step="1"
                value={openingInput}
                onChange={(e) => setOpeningInput(e.target.value)}
                placeholder="0"
                className={control}
              />
            </label>
            <button
              disabled={busy}
              className="rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground disabled:opacity-50"
            >
              Save
            </button>
          </div>
        </form>

        <form
          className="grid gap-2 rounded-lg border bg-background p-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const amt = Number(amount);
            if (!Number.isFinite(amt) || amt <= 0) {
              setError("Expense amount must be positive.");
              return;
            }
            void runAction(async () => {
              await onAddExpense({
                amount: amt,
                spent_on: spentOn,
                category,
                payment_mode: mode,
                note,
              });
              setAmount("");
              setNote("");
            });
          }}
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground sm:col-span-2">
            Record expense
          </p>
          <label className="text-xs">
            Amount (₹)
            <input
              type="number"
              min="1"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={control}
            />
          </label>
          <label className="text-xs">
            Date
            <input
              type="date"
              required
              value={spentOn}
              onChange={(e) => setSpentOn(e.target.value)}
              className={control}
            />
          </label>
          <label className="text-xs">
            Category
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={control}
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs">
            Mode
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as PaymentMode)}
              className={control}
            >
              {PAYMENT_MODES.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_MODE_LABELS[m]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs sm:col-span-2">
            Note
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Petrol, rent, tea, salary…"
              className={control}
            />
          </label>
          <button
            disabled={busy}
            className="rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground sm:col-span-2 disabled:opacity-50"
          >
            Add expense
          </button>
        </form>
      </div>

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}

      <div>
        <h3 className="text-sm font-semibold">Expenses in period ({report.expenses.length})</h3>
        {report.expenses.length === 0 ? (
          <p className="mt-1 text-xs text-muted-foreground">No expenses recorded in this period.</p>
        ) : (
          <ul className="mt-2 divide-y rounded-lg border bg-background">
            {report.expenses.map((ex) => (
              <li
                key={ex.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium tabular-nums">
                    {inr(ex.amount)}{" "}
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium">
                      {ex.category}
                    </span>{" "}
                    {ex.payment_mode && (
                      <span className="text-[10px] uppercase text-muted-foreground">
                        {PAYMENT_MODE_LABELS[ex.payment_mode]}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {ex.spent_on}
                    {ex.note ? ` · ${ex.note}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction(() => onDeleteExpense(ex.id))}
                  aria-label={`Delete expense ${ex.category}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-destructive/30 px-2 py-1 text-xs text-destructive hover:bg-destructive/5"
                >
                  <Trash2 className="h-3 w-3" />
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
