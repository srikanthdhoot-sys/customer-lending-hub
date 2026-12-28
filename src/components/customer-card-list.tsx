import {
  CheckCircle2,
  FileSpreadsheet,
  History,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Wallet,
} from "lucide-react";
import { callHref, whatsappReminderUrl } from "@/lib/contact";
import type { DeviceLedger } from "@/lib/device-schema";
import { inr, splitPrincipalInterest } from "@/lib/emi";

type DeviceCustomer = DeviceLedger["customers"][number];
type DeviceLoan = DeviceLedger["loans"][number];

export type LoanCardRow = {
  loan: DeviceLoan;
  customer: DeviceCustomer;
  status: "Closed" | "Overdue" | "Due soon" | "Active";
  nextDue: string | null;
  summary: {
    emi: number;
    total: number;
    paid: number;
    balance: number;
    overdue: number;
  };
};

export function statusBadgeClass(status: string): string {
  switch (status) {
    case "Overdue":
      return "border-destructive/30 bg-destructive/10 text-destructive";
    case "Due soon":
      return "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300";
    case "Closed":
      return "border-border bg-secondary text-secondary-foreground";
    default:
      return "border-primary/25 bg-primary/10 text-primary";
  }
}

export function CustomerCardList({
  rows,
  firmName,
  emptyMessage,
  onPay,
  onSettle,
  onEdit,
  onHistory,
  onExcel,
}: {
  rows: LoanCardRow[];
  firmName: string;
  emptyMessage: string;
  onPay: (loanId: string) => void;
  onSettle: (loanId: string, balance: number) => void;
  onEdit: (customer: DeviceCustomer) => void;
  onHistory: (loanId: string) => void;
  onExcel: (row: LoanCardRow) => void;
}) {
  if (rows.length === 0) {
    return (
      <div className="rounded-xl border bg-card px-4 py-8 text-sm text-muted-foreground md:hidden">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="space-y-2.5 md:hidden">
      {rows.map((row) => {
        const { loan, customer, summary: s, status, nextDue } = row;
        const split = splitPrincipalInterest(
          Number(loan.principal),
          Number(loan.annual_rate),
          loan.months,
          s.paid,
        );
        const tel = callHref(customer.phone);
        const wa = whatsappReminderUrl({
          phone: customer.phone,
          firmName,
          customerName: customer.name,
          emi: s.emi,
          overdue: s.overdue,
          balance: s.balance,
          nextDue,
        });

        return (
          <article key={loan.id} className="space-y-3 rounded-2xl border bg-card p-3.5 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h3 className="truncate font-display text-base font-semibold">{customer.name}</h3>
                  {(loan.page_ref || customer.page_ref) && (
                    <span className="shrink-0 rounded-md border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground/80">
                      Ref: {loan.page_ref || customer.page_ref}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {inr(Number(loan.principal))} · {Number(loan.annual_rate)}% · {loan.months} mo ·{" "}
                  <span className="whitespace-nowrap">from {loan.start_date}</span>
                </p>
                {loan.collateral_note && (
                  <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                    Item: {loan.collateral_note}
                  </p>
                )}
                {nextDue && status !== "Closed" && (
                  <p className="mt-0.5 text-[11px] font-medium text-foreground/80">
                    Next due: {nextDue}
                  </p>
                )}
              </div>
              <span
                className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClass(status)}`}
              >
                {status}
              </span>
            </div>

            {(customer.alt_phone ||
              customer.guarantor_name ||
              customer.id_proof ||
              customer.notes) && (
              <div className="space-y-0.5 rounded-lg bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                {customer.alt_phone && <p className="truncate">Alt: {customer.alt_phone}</p>}
                {customer.id_proof && <p className="truncate">ID: {customer.id_proof}</p>}
                {customer.guarantor_name && (
                  <p className="truncate">
                    Guarantor: {customer.guarantor_name}
                    {customer.guarantor_phone ? ` (${customer.guarantor_phone})` : ""}
                  </p>
                )}
                {customer.notes && <p className="line-clamp-2">{customer.notes}</p>}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 rounded-xl bg-muted/50 px-3 py-2 text-xs tabular-nums">
              <div>
                <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
                  EMI
                </span>
                <span className="font-semibold">{inr(s.emi)}</span>
              </div>
              <div>
                <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
                  Balance
                </span>
                <span className="font-semibold">{s.balance <= 0 ? "Closed" : inr(s.balance)}</span>
              </div>
              <div>
                <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
                  Overdue
                </span>
                <span
                  className={`font-semibold ${s.overdue > 0 ? "text-destructive" : "text-muted-foreground"}`}
                >
                  {inr(s.overdue)}
                </span>
              </div>
            </div>

            <p className="text-[10px] tabular-nums text-muted-foreground">
              Paid {inr(s.paid)} (P {inr(split.paidPrincipal)} · I {inr(split.paidInterest)})
              {s.balance > 0
                ? ` · Bal P ${inr(split.balancePrincipal)} · I ${inr(split.balanceInterest)}`
                : ""}
            </p>

            <div className="flex flex-wrap items-center gap-1.5">
              {s.balance > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => onPay(loan.id)}
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    Pay
                  </button>
                  <button
                    type="button"
                    onClick={() => onSettle(loan.id, s.balance)}
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-xs font-medium text-primary"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Settle
                  </button>
                </>
              )}
              {tel && (
                <a
                  href={tel}
                  aria-label={`Call ${customer.name}`}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
                >
                  <Phone className="h-3.5 w-3.5 text-primary" />
                  Call
                </a>
              )}
              {wa && (
                <a
                  href={wa}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`WhatsApp ${customer.name}`}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  WhatsApp
                </a>
              )}
              <button
                type="button"
                onClick={() => onHistory(loan.id)}
                aria-label={`Payment history for ${customer.name}`}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
              >
                <History className="h-3.5 w-3.5" />
                History
              </button>
              <button
                type="button"
                onClick={() => onEdit(customer)}
                aria-label={`Edit ${customer.name}`}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </button>
              <button
                type="button"
                onClick={() => onExcel(row)}
                aria-label={`Export Excel statement for ${customer.name}`}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Excel
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function LoanFreeCustomerCards({
  customers,
  onAddLoan,
  onEdit,
}: {
  customers: DeviceCustomer[];
  onAddLoan: (customerId: string) => void;
  onEdit: (customer: DeviceCustomer) => void;
}) {
  return (
    <ul className="mt-3 grid gap-2 md:grid-cols-2">
      {customers.map((c) => {
        const tel = callHref(c.phone);
        return (
          <li
            key={c.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-background px-3 py-2.5"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="truncate font-medium">{c.name}</p>
                {c.page_ref && (
                  <span className="shrink-0 rounded border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground/80">
                    Ref: {c.page_ref}
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-muted-foreground">
                {[c.phone, c.alt_phone, c.address, c.guarantor_name].filter(Boolean).join(" · ") ||
                  "No contact details"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {tel && (
                <a
                  href={tel}
                  aria-label={`Call ${c.name}`}
                  className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs"
                >
                  <Phone className="h-3 w-3 text-primary" />
                  Call
                </a>
              )}
              <button
                type="button"
                onClick={() => onEdit(c)}
                aria-label={`Edit ${c.name}`}
                className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs"
              >
                <Pencil className="h-3 w-3" />
                Edit
              </button>
              <button
                type="button"
                onClick={() => onAddLoan(c.id)}
                className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground"
              >
                <Plus className="h-3 w-3" />
                Loan
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
