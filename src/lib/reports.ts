import { z } from "zod";
import { ledgerForFirm, repaymentCredit, type DeviceLedger } from "./device-schema";
import { loanSummary, nextDueDate, splitAmountByLoan, splitPrincipalInterest } from "./emi";

export function localDate(today = new Date()): string {
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

/** Activity is inclusive of both dates; balances and overdue are as of the end date. */
export function prepareReports(data: DeviceLedger, firmId: string, from: string, to: string) {
  const firm = data.firms.find((f) => f.id === firmId);
  if (!firm) throw new Error("Choose a valid firm.");
  if (!z.iso.date().safeParse(from).success || !z.iso.date().safeParse(to).success || from > to)
    throw new Error("Choose a valid date range with the start before the end.");
  const book = ledgerForFirm(data, firmId);
  const loans = book.loans.filter((l) => l.start_date <= to);
  const loanIds = new Set(loans.map((l) => l.id));
  const payments = book.repayments.filter((p) => loanIds.has(p.loan_id) && p.paid_on <= to);
  const customers = new Map(book.customers.map((c) => [c.id, c]));
  const loanMap = new Map(loans.map((l) => [l.id, l]));
  const paid = new Map<string, number>();
  for (const p of payments) {
    paid.set(p.loan_id, (paid.get(p.loan_id) ?? 0) + repaymentCredit(p));
  }
  const snapshots = loans.map((l) => {
    const loanPaid = paid.get(l.id) ?? 0;
    return {
      loan: l,
      summary: loanSummary(l, loanPaid, new Date(`${to}T00:00:00`)),
      split: splitPrincipalInterest(l.principal, l.annual_rate, l.months, loanPaid),
    };
  });
  const overdue = snapshots
    .filter((r) => r.summary.overdue > 0)
    .map(({ loan, summary }) => {
      const c = customers.get(loan.customer_id);
      return {
        customer: c?.name ?? "—",
        pageRef: loan.page_ref || c?.page_ref || "",
        phone: c?.phone ?? "",
        loanId: loan.id,
        start: loan.start_date,
        emi: summary.emi,
        paid: summary.paid,
        balance: summary.balance,
        overdue: summary.overdue,
        nextDue: nextDueDate(loan, summary.paid),
      };
    })
    .sort((a, b) => b.overdue - a.overdue || a.customer.localeCompare(b.customer));

  const inRange = (date: string) => date >= from && date <= to;
  const periodPayments = payments.filter((p) => inRange(p.paid_on));
  const periodExpenses = book.expenses
    .filter((e) => inRange(e.spent_on))
    .sort(
      (a, b) => b.spent_on.localeCompare(a.spent_on) || b.created_at.localeCompare(a.created_at),
    );

  let collectedPrincipal = 0;
  let collectedInterest = 0;
  let collectedCash = 0;
  let collectedUpi = 0;
  let collectedBank = 0;
  let collectedUnspecified = 0;
  let lateFees = 0;
  let waivers = 0;

  for (const p of periodPayments) {
    const loan = loanMap.get(p.loan_id);
    if (loan) {
      const part = splitAmountByLoan(loan, p.amount);
      collectedPrincipal += part.principal;
      collectedInterest += part.interest;
    }
    const fee = Math.max(0, Number(p.late_fee ?? 0));
    lateFees += fee;
    waivers += Math.max(0, Number(p.waiver ?? 0));
    const received = Number(p.amount) + fee;
    if (p.payment_mode === "cash") collectedCash += received;
    else if (p.payment_mode === "upi") collectedUpi += received;
    else if (p.payment_mode === "bank") collectedBank += received;
    else collectedUnspecified += received;
  }

  const expensesTotal = periodExpenses.reduce((s, e) => s + Number(e.amount), 0);
  const openingCash = Math.max(0, Number(firm.opening_cash ?? 0));
  const totalLentInPeriod = loans
    .filter((l) => inRange(l.start_date))
    .reduce((s, l) => s + Number(l.principal), 0);
  const totalCollectedInPeriod = periodPayments.reduce((s, p) => s + Number(p.amount), 0);

  const entries = [
    ...loans
      .filter((l) => inRange(l.start_date))
      .map((l) => ({
        id: l.id,
        loanId: l.id,
        date: l.start_date,
        customer: customers.get(l.customer_id)?.name ?? "—",
        type: "Loan issued",
        lent: l.principal,
        collected: 0,
        note: l.collateral_note ?? "",
      })),
    ...periodPayments.map((p) => {
      const tags = [
        p.receipt_no ? `#${p.receipt_no}` : "",
        p.payment_mode ? p.payment_mode.toUpperCase() : "",
        (p.late_fee ?? 0) > 0 ? `+fee ₹${p.late_fee}` : "",
        (p.waiver ?? 0) > 0 ? `waiver ₹${p.waiver}` : "",
        p.note ?? "",
      ]
        .filter(Boolean)
        .join(" · ");
      return {
        id: p.id,
        loanId: p.loan_id,
        date: p.paid_on,
        customer: customers.get(loanMap.get(p.loan_id)?.customer_id ?? "")?.name ?? "—",
        type: "Payment received",
        lent: 0,
        collected: p.amount,
        note: tags,
      };
    }),
  ].sort(
    (a, b) =>
      a.date.localeCompare(b.date) || a.type.localeCompare(b.type) || a.id.localeCompare(b.id),
  );

  const months = new Map<
    string,
    { month: string; lent: number; collected: number; loans: number; payments: number }
  >();
  for (const e of entries) {
    const month = e.date.slice(0, 7);
    const row = months.get(month) ?? { month, lent: 0, collected: 0, loans: 0, payments: 0 };
    row.lent += e.lent;
    row.collected += e.collected;
    if (e.type === "Loan issued") row.loans++;
    else row.payments++;
    months.set(month, row);
  }

  return {
    firm: firm.name,
    firmId: firm.id,
    from,
    to,
    entries,
    monthly: [...months.values()],
    overdue,
    expenses: periodExpenses,
    totals: {
      lent: totalLentInPeriod,
      collected: totalCollectedInPeriod,
      balance: snapshots.reduce((s, r) => s + r.summary.balance, 0),
      overdue: snapshots.reduce((s, r) => s + r.summary.overdue, 0),
    },
    split: {
      collectedPrincipal,
      collectedInterest,
      balancePrincipal: snapshots.reduce((s, r) => s + r.split.balancePrincipal, 0),
      balanceInterest: snapshots.reduce((s, r) => s + r.split.balanceInterest, 0),
    },
    cashflow: {
      openingCash,
      collectedCash,
      collectedUpi,
      collectedBank,
      collectedUnspecified,
      lateFees,
      waivers,
      expensesTotal,
      netCashPosition:
        openingCash + totalCollectedInPeriod + lateFees - expensesTotal - totalLentInPeriod,
      operatingProfitEst: collectedInterest + lateFees - expensesTotal - waivers,
    },
  };
}
export type Reports = ReturnType<typeof prepareReports>;
