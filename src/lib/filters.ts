import { loanSummary } from "./emi";
import { customerStatus, loanStatus } from "./statement";

export const STATUS_FILTERS = ["All", "Active", "Overdue", "Closed", "No loan"] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

type Cust = { id: string };
type Ln = {
  id: string;
  customer_id: string;
  principal: number;
  annual_rate: number;
  months: number;
  start_date: string;
};
type Py = { loan_id: string; amount: number };

/** Every customer's overall status, keyed by customer id: No loan / Overdue / Closed / Active. */
export function statusesByCustomer(
  customers: Cust[],
  loans: Ln[],
  pays: Py[],
): Map<string, string> {
  const perLoan = loans.map((loan) => {
    const paid = pays
      .filter((p) => p.loan_id === loan.id)
      .reduce((t, p) => t + Number(p.amount), 0);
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
  const counts: Record<StatusFilter, number> = {
    All: statuses.size,
    Active: 0,
    Overdue: 0,
    Closed: 0,
    "No loan": 0,
  };
  for (const s of statuses.values())
    if (s === "Active" || s === "Overdue" || s === "Closed" || s === "No loan") counts[s] += 1;
  return counts;
}

/** The three columns the customer list can be sorted by. */
export const SORT_FIELDS = ["name", "balance", "overdue"] as const;
export type SortField = (typeof SORT_FIELDS)[number];
export type SortDir = "asc" | "desc";

export const SORT_LABELS: Record<SortField, string> = {
  name: "Name",
  balance: "Outstanding balance",
  overdue: "Overdue amount",
};

type Sortable = { name: string; balance: number; overdue: number };

/**
 * Sort a list of customers/loans by name, outstanding balance or overdue amount.
 * Equal values fall back to name so the order is always the same, and the
 * input array is never modified.
 */
export function sortRows<T extends Sortable>(
  rows: T[],
  field: SortField,
  dir: SortDir = "asc",
): T[] {
  const sign = dir === "asc" ? 1 : -1;
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });
  return [...rows].sort((a, b) => {
    if (field === "name") return sign * byName(a, b);
    const diff = field === "balance" ? a.balance - b.balance : a.overdue - b.overdue;
    return diff !== 0 ? sign * diff : byName(a, b);
  });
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
