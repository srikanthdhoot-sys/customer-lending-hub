/** Monthly EMI with flat simple interest: total = P × (1 + rate × years). rate = annual % */
export function calcEmi(principal: number, annualRate: number, months: number): number {
  if (principal <= 0 || months <= 0) return 0;
  const total = principal * (1 + (annualRate / 100) * (months / 12));
  return total / months;
}
export const inr = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n);

export function monthsElapsed(start: string, today: Date = new Date()): number {
  const s = new Date(start + "T00:00:00");
  let m = (today.getFullYear() - s.getFullYear()) * 12 + (today.getMonth() - s.getMonth());
  if (today.getDate() < s.getDate()) m -= 1;
  return Math.max(0, m);
}

/** Half-rupee tolerance matching whole-rupee INR display so rounding residuals never flag Overdue ₹0. */
const ROUNDING_TOLERANCE = 0.5;

/** Summary of a loan: EMIs are due monthly, first one a month after start. */
export function loanSummary(
  loan: { principal: number; annual_rate: number; months: number; start_date: string },
  paid: number,
  today: Date = new Date(),
) {
  const emi = calcEmi(loan.principal, loan.annual_rate, loan.months);
  const total = emi * loan.months;
  const due = Math.min(monthsElapsed(loan.start_date, today), loan.months);
  const rawBalance = total - paid;
  const rawOverdue = emi * due - paid;
  return {
    emi,
    total,
    paid,
    balance: rawBalance < ROUNDING_TOLERANCE ? 0 : rawBalance,
    overdue: rawOverdue < ROUNDING_TOLERANCE ? 0 : rawOverdue,
  };
}

function addMonthsClampedLocal(isoDate: string, monthsToAdd: number): string {
  const parts = isoDate.split("-").map(Number);
  const y = parts[0] ?? 1970;
  const m = (parts[1] ?? 1) - 1;
  const d = parts[2] ?? 1;
  const totalMonths = m + monthsToAdd;
  const targetYear = y + Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;
  const maxDay = new Date(targetYear, targetMonth + 1, 0).getDate();
  const targetDay = Math.min(d, maxDay);
  return `${targetYear}-${String(targetMonth + 1).padStart(2, "0")}-${String(targetDay).padStart(2, "0")}`;
}

/** Calendar-day difference from local `today` midnight to an ISO YYYY-MM-DD date. */
export function daysUntilDue(dueDate: string, today: Date = new Date()): number {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const parts = dueDate.split("-").map(Number);
  const target = new Date(parts[0] ?? 1970, (parts[1] ?? 1) - 1, parts[2] ?? 1);
  return Math.round((target.getTime() - start.getTime()) / 86_400_000);
}

/**
 * Next unpaid EMI due date (YYYY-MM-DD), using month-end clamping.
 * Returns null if the loan is fully paid or has invalid terms.
 */
export function nextDueDate(
  loan: { principal: number; annual_rate: number; months: number; start_date: string },
  paid: number,
): string | null {
  const emi = calcEmi(loan.principal, loan.annual_rate, loan.months);
  if (emi <= 0 || loan.months <= 0) return null;
  const total = emi * loan.months;
  if (paid >= total - ROUNDING_TOLERANCE) return null;
  const installmentsCovered = Math.floor((Math.max(0, paid) + ROUNDING_TOLERANCE) / emi);
  const nextIndex = installmentsCovered + 1;
  if (nextIndex > loan.months) return null;
  return addMonthsClampedLocal(loan.start_date, nextIndex);
}

/** True when a running, non-overdue loan has its next EMI due within `windowDays` (inclusive). */
export function isDueSoon(
  loan: { principal: number; annual_rate: number; months: number; start_date: string },
  paid: number,
  today: Date = new Date(),
  windowDays = 7,
): boolean {
  const s = loanSummary(loan, paid, today);
  if (s.balance <= 0 || s.overdue > 0) return false;
  const due = nextDueDate(loan, paid);
  if (!due) return false;
  const days = daysUntilDue(due, today);
  return days >= 0 && days <= windowDays;
}

/** Proportional flat simple-interest split for an amount against a loan's terms. */
export function splitAmountByLoan(
  loan: { principal: number; annual_rate: number; months: number },
  amount: number,
): { principal: number; interest: number } {
  const safeAmount = Math.max(0, amount);
  const emi = calcEmi(loan.principal, loan.annual_rate, loan.months);
  const total = emi * loan.months;
  if (total <= 0 || safeAmount <= 0) return { principal: 0, interest: 0 };
  const principalPart = safeAmount * (Math.max(0, loan.principal) / total);
  return { principal: principalPart, interest: Math.max(0, safeAmount - principalPart) };
}

/**
 * Flat simple-interest split of total payable, amount paid, and remaining balance
 * into Principal and Interest components.
 */
export function splitPrincipalInterest(
  principal: number,
  annualRate: number,
  months: number,
  paid: number,
): {
  totalPrincipal: number;
  totalInterest: number;
  paidPrincipal: number;
  paidInterest: number;
  balancePrincipal: number;
  balanceInterest: number;
} {
  const safePrincipal = Math.max(0, principal);
  const emi = calcEmi(safePrincipal, annualRate, months);
  const total = emi * months;
  const totalInterest = Math.max(0, total - safePrincipal);
  const effectivePaid = Math.min(Math.max(0, paid), total);
  const principalShare = total > 0 ? safePrincipal / total : 0;
  const paidPrincipal = Math.min(safePrincipal, effectivePaid * principalShare);
  const paidInterest = Math.min(totalInterest, Math.max(0, effectivePaid - paidPrincipal));
  return {
    totalPrincipal: safePrincipal,
    totalInterest,
    paidPrincipal,
    paidInterest,
    balancePrincipal: Math.max(0, safePrincipal - paidPrincipal),
    balanceInterest: Math.max(0, totalInterest - paidInterest),
  };
}

export type EmiInstallmentStatus =
  "Paid" | "Partial" | "Overdue" | "Due today" | "Due soon" | "Upcoming";

export type EmiScheduleRow = {
  index: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
  paidOn: string | null;
  status: EmiInstallmentStatus;
};

/**
 * Full installment-by-installment EMI schedule (1..months), allocating cumulative
 * repayments chronologically (with final-installment rounding adjustment).
 */
export function buildEmiSchedule(
  loan: { principal: number; annual_rate: number; months: number; start_date: string },
  payments: { amount: number; waiver?: number | null | undefined; paid_on: string }[],
  today: Date = new Date(),
  dueSoonDays = 7,
): EmiScheduleRow[] {
  const emi = calcEmi(loan.principal, loan.annual_rate, loan.months);
  if (emi <= 0 || loan.months <= 0) return [];
  const total = emi * loan.months;

  const sorted = [...payments].sort((a, b) => a.paid_on.localeCompare(b.paid_on));
  let payIdx = 0;
  let payLeft = sorted[0]
    ? Number(sorted[0].amount) + Math.max(0, Number(sorted[0].waiver ?? 0))
    : 0;

  const rows: EmiScheduleRow[] = [];
  let scheduledSum = 0;
  for (let k = 1; k <= loan.months; k++) {
    const isFinal = k === loan.months;
    const installment = isFinal ? Math.max(0, total - scheduledSum) : emi;
    scheduledSum += installment;
    const dueDate = addMonthsClampedLocal(loan.start_date, k);

    let allocated = 0;
    let settledOn: string | null = null;
    let remaining = installment;

    while (remaining > 0 && payIdx < sorted.length) {
      if (payLeft <= 0) {
        payIdx++;
        payLeft = sorted[payIdx]
          ? Number(sorted[payIdx]!.amount) + Math.max(0, Number(sorted[payIdx]!.waiver ?? 0))
          : 0;
        continue;
      }
      const take = Math.min(remaining, payLeft);
      allocated += take;
      payLeft -= take;
      remaining -= take;
      settledOn = sorted[payIdx]!.paid_on;
      if (payLeft <= 0) {
        payIdx++;
        payLeft = sorted[payIdx]
          ? Number(sorted[payIdx]!.amount) + Math.max(0, Number(sorted[payIdx]!.waiver ?? 0))
          : 0;
      }
    }

    const days = daysUntilDue(dueDate, today);
    let status: EmiInstallmentStatus;
    if (installment - allocated < ROUNDING_TOLERANCE) {
      status = "Paid";
    } else if (days < 0) {
      status = "Overdue";
    } else if (allocated >= ROUNDING_TOLERANCE) {
      status = "Partial";
    } else if (days === 0) {
      status = "Due today";
    } else if (days <= dueSoonDays) {
      status = "Due soon";
    } else {
      status = "Upcoming";
    }

    rows.push({
      index: k,
      dueDate,
      amount: installment,
      paidAmount: Math.min(installment, allocated),
      paidOn: allocated >= ROUNDING_TOLERANCE ? settledOn : null,
      status,
    });
  }
  return rows;
}
