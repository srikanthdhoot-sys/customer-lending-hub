import { loanSummary } from "./emi";
import { customerStatus, loanStatus } from "./statement";

export const STATUS_FILTERS = ["All", "Active", "Overdue", "Closed", "No loan"] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

type Cust = { id: string };
type Ln = { id: string; customer_id: string; principal: number; annual_rate: number; months: number; start_date: string };
type Py = { loan_id: string; amount: number };

/** Every customer's overall status, keyed by customer id: No loan / Overdue / Closed / Active. */
export function statusesByCustomer(customers: Cust[], loans: Ln[], pays: Py[]): Map<string, string> {
  const perLoan = loans.map((loan) => {
    const paid = pays.filter((p) => p.loan_id === loan.id).reduce((t, p) => t + Number(p.amount), 0);
    return { customer_id: loan.customer_id, status: loanStatus(loanSummary(loan, paid)) };
  });
  return new Map(
    customers.map((c) => [
      c.id,
      customerStatus(perLoan.filter((l) => l.customer_id === c.id).map((l) => l.status)),
    ]),
  );
}

/** How many customers sit in each bucket, for the filter chips. */
export function statusCounts(statuses: Map<string, string>): Record<StatusFilter, number> {
  const counts: Record<StatusFilter, number> = { All: statuses.size, Active: 0, Overdue: 0, Closed: 0, "No loan": 0 };
  for (const s of statuses.values()) if (s === "Active" || s === "Overdue" || s === "Closed" || s === "No loan") counts[s] += 1;
  return counts;
}

type Searchable = { name: string; phone?: string | null };

const digits = (s: string) => s.replace(/\D/g, "");

/**
 * Does this customer match the search box? Matches a name fragment (any case)
 * or a phone fragment typed with or without spaces, dashes or a +91 prefix.
 * An empty search matches everyone.
 */
export function matchesQuery(c: Searchable, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  if (c.name.toLowerCase().includes(needle)) return true;
  const numbers = digits(needle);
  return numbers.length > 0 && digits(c.phone ?? "").includes(numbers);
}
