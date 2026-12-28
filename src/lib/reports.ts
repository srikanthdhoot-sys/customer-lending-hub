import { z } from "zod";
import { ledgerForFirm, type DeviceLedger } from "./device-schema";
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
  for (const p of payments) paid.set(p.loan_id, (paid.get(p.loan_id) ?? 0) + p.amount);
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
    .map(({ loan, summary }) => ({
      customer: customers.get(loan.customer_id)?.name ?? "—",
      pageRef: customers.get(loan.customer_id)?.page_ref ?? "",
      phone: customers.get(loan.customer_id)?.phone ?? "",
      loanId: loan.id,
      start: loan.start_date,
      emi: summary.emi,
      paid: summary.paid,
      balance: summary.balance,
      overdue: summary.overdue,
      nextDue: nextDueDate(loan, summary.paid),
    }))
    .sort((a, b) => b.overdue - a.overdue || a.customer.localeCompare(b.customer));
  const inRange = (date: string) => date >= from && date <= to;
  const periodPayments = payments.filter((p) => inRange(p.paid_on));
  let collectedPrincipal = 0;
  let collectedInterest = 0;
  for (const p of periodPayments) {
    const loan = loanMap.get(p.loan_id);
    if (!loan) continue;
    const part = splitAmountByLoan(loan, p.amount);
    collectedPrincipal += part.principal;
    collectedInterest += part.interest;
  }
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
        note: "",
      })),
    ...periodPayments.map((p) => ({
      id: p.id,
      loanId: p.loan_id,
      date: p.paid_on,
      customer: customers.get(loanMap.get(p.loan_id)?.customer_id ?? "")?.name ?? "—",
      type: "Payment received",
      lent: 0,
      collected: p.amount,
      note: p.note ?? "",
    })),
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
    from,
    to,
    entries,
    monthly: [...months.values()],
    overdue,
    totals: {
      lent: entries.reduce((s, e) => s + e.lent, 0),
      collected: entries.reduce((s, e) => s + e.collected, 0),
      balance: snapshots.reduce((s, r) => s + r.summary.balance, 0),
      overdue: snapshots.reduce((s, r) => s + r.summary.overdue, 0),
    },
    split: {
      collectedPrincipal,
      collectedInterest,
      balancePrincipal: snapshots.reduce((s, r) => s + r.split.balancePrincipal, 0),
      balanceInterest: snapshots.reduce((s, r) => s + r.split.balanceInterest, 0),
    },
  };
}
export type Reports = ReturnType<typeof prepareReports>;
