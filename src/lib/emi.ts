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

/** Summary of a loan: EMIs are due monthly, first one a month after start. */
export function loanSummary(
  loan: { principal: number; annual_rate: number; months: number; start_date: string },
  paid: number,
  today: Date = new Date(),
) {
  const emi = calcEmi(loan.principal, loan.annual_rate, loan.months);
  const total = emi * loan.months;
  const due = Math.min(monthsElapsed(loan.start_date, today), loan.months);
  const overdue = Math.max(0, emi * due - paid);
  return { emi, total, paid, balance: Math.max(0, total - paid), overdue };
}
