import { Building2, ChevronRight } from "lucide-react";
import { ledgerForFirm, repaymentCredit, type DeviceLedger } from "@/lib/device-schema";
import { inr, isDueSoon, loanSummary, splitPrincipalInterest } from "@/lib/emi";

export function AllFirmsSummary({
  data,
  activeFirmId,
  onSelectFirm,
}: {
  data: DeviceLedger;
  activeFirmId: string;
  onSelectFirm: (firmId: string) => void;
}) {
  const perFirm = data.firms.map((firm) => {
    const book = ledgerForFirm(data, firm.id);
    let lent = 0;
    let collected = 0;
    let collectedPrincipal = 0;
    let collectedInterest = 0;
    let balance = 0;
    let balancePrincipal = 0;
    let balanceInterest = 0;
    let overdue = 0;
    let dueSoonCount = 0;
    for (const loan of book.loans) {
      const paid = book.repayments
        .filter((p) => p.loan_id === loan.id)
        .reduce((sum, p) => sum + repaymentCredit(p), 0);
      const s = loanSummary(loan, paid);
      const split = splitPrincipalInterest(loan.principal, loan.annual_rate, loan.months, paid);
      lent += Number(loan.principal);
      collected += s.paid;
      collectedPrincipal += split.paidPrincipal;
      collectedInterest += split.paidInterest;
      balance += s.balance;
      balancePrincipal += split.balancePrincipal;
      balanceInterest += split.balanceInterest;
      overdue += s.overdue;
      if (isDueSoon(loan, paid)) dueSoonCount += 1;
    }
    return {
      firm,
      customers: book.customers.length,
      loans: book.loans.length,
      lent,
      collected,
      collectedPrincipal,
      collectedInterest,
      balance,
      balancePrincipal,
      balanceInterest,
      overdue,
      dueSoonCount,
    };
  });

  const combined = perFirm.reduce(
    (acc, f) => ({
      customers: acc.customers + f.customers,
      loans: acc.loans + f.loans,
      lent: acc.lent + f.lent,
      collected: acc.collected + f.collected,
      collectedPrincipal: acc.collectedPrincipal + f.collectedPrincipal,
      collectedInterest: acc.collectedInterest + f.collectedInterest,
      balance: acc.balance + f.balance,
      balancePrincipal: acc.balancePrincipal + f.balancePrincipal,
      balanceInterest: acc.balanceInterest + f.balanceInterest,
      overdue: acc.overdue + f.overdue,
      dueSoonCount: acc.dueSoonCount + f.dueSoonCount,
    }),
    {
      customers: 0,
      loans: 0,
      lent: 0,
      collected: 0,
      collectedPrincipal: 0,
      collectedInterest: 0,
      balance: 0,
      balancePrincipal: 0,
      balanceInterest: 0,
      overdue: 0,
      dueSoonCount: 0,
    },
  );

  return (
    <section
      aria-label="All firms summary"
      className="space-y-3 rounded-2xl border border-primary/20 bg-primary/5 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-primary" />
          <h3 className="font-display text-base sm:text-lg">
            All firms overview ({data.firms.map((f) => f.name).join(" + ")})
          </h3>
        </div>
        <span className="text-xs text-muted-foreground">
          {combined.customers} customers · {combined.loans} loans
          {combined.dueSoonCount > 0 ? ` · ${combined.dueSoonCount} due soon` : ""}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl border bg-card p-3">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Total lent</p>
          <p className="mt-1 font-display text-lg tabular-nums">{inr(combined.lent)}</p>
        </div>
        <div className="rounded-xl border bg-card p-3">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Collected</p>
          <p className="mt-1 font-display text-lg tabular-nums text-primary">
            {inr(combined.collected)}
          </p>
          <p className="mt-0.5 text-[10px] tabular-nums text-muted-foreground">
            P {inr(combined.collectedPrincipal)} · I {inr(combined.collectedInterest)}
          </p>
        </div>
        <div className="rounded-xl border bg-card p-3">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Outstanding</p>
          <p className="mt-1 font-display text-lg tabular-nums">{inr(combined.balance)}</p>
          <p className="mt-0.5 text-[10px] tabular-nums text-muted-foreground">
            P {inr(combined.balancePrincipal)} · I {inr(combined.balanceInterest)}
          </p>
        </div>
        <div className="rounded-xl border bg-card p-3">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Overdue</p>
          <p
            className={`mt-1 font-display text-lg tabular-nums ${combined.overdue > 0 ? "text-destructive" : "text-muted-foreground"}`}
          >
            {inr(combined.overdue)}
          </p>
          {combined.dueSoonCount > 0 && (
            <p className="mt-0.5 text-[10px] text-amber-700 dark:text-amber-400">
              {combined.dueSoonCount} loan{combined.dueSoonCount === 1 ? "" : "s"} due in 7 days
            </p>
          )}
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        {perFirm.map((f) => {
          const active = f.firm.id === activeFirmId;
          return (
            <button
              key={f.firm.id}
              type="button"
              onClick={() => onSelectFirm(f.firm.id)}
              className={`group flex flex-col gap-1.5 rounded-xl border p-3 text-left transition-colors ${
                active
                  ? "border-primary bg-card ring-1 ring-primary/30"
                  : "border-border/80 bg-card/80 hover:border-primary/40 hover:bg-card"
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="font-display text-sm font-semibold">{f.firm.name}</span>
                <span className="inline-flex items-center gap-0.5 text-[11px] text-muted-foreground group-hover:text-primary">
                  {active ? "Open" : "Switch"}
                  <ChevronRight className="h-3 w-3" />
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1 text-[11px] tabular-nums">
                <div>
                  <span className="block text-muted-foreground">Lent</span>
                  <span className="font-medium">{inr(f.lent)}</span>
                </div>
                <div>
                  <span className="block text-muted-foreground">Balance</span>
                  <span className="font-medium">{inr(f.balance)}</span>
                </div>
                <div>
                  <span className="block text-muted-foreground">Overdue</span>
                  <span
                    className={`font-medium ${f.overdue > 0 ? "text-destructive" : "text-muted-foreground"}`}
                  >
                    {inr(f.overdue)}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
      <p className="text-[11px] text-muted-foreground">
        Combined view is read-only. Each firm’s customers, loans, payments, and Excel exports stay
        separate.
      </p>
    </section>
  );
}
