import { isDueSoon, loanSummary } from "./emi";
import { customerStatus, loanStatus } from "./statement";

export const STATUS_FILTERS = [
  "All",
  "Active",
  "Due soon",
  "Overdue",
  "Closed",
  "No loan",
] as const;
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
type Py = { loan_id: string; amount: number; waiver?: number | null | undefined };

/** Status for a single loan: Closed / Overdue / Due soon / Active. */
export function loanBucketStatus(
  loan: { principal: number; annual_rate: number; months: number; start_date: string },
  paid: number,
  today: Date = new Date(),
): "Closed" | "Overdue" | "Due soon" | "Active" {
  const s = loanSummary(loan, paid, today);
  const base = loanStatus(s);
  if (base === "Closed" || base === "Overdue") return base;
  return isDueSoon(loan, paid, today) ? "Due soon" : "Active";
}

/** Every customer's overall status, keyed by customer id: No loan / Overdue / Due soon / Closed / Active. */
export function statusesByCustomer(
  customers: Cust[],
  loans: Ln[],
  pays: Py[],
  today: Date = new Date(),
): Map<string, string> {
  const perLoan = loans.map((loan) => {
    const paid = pays
      .filter((p) => p.loan_id === loan.id)
      .reduce((t, p) => t + Number(p.amount) + Math.max(0, Number(p.waiver ?? 0)), 0);
    return {
      customer_id: loan.customer_id,
      status: loanBucketStatus(loan, paid, today),
    };
  });
  return new Map(
    customers.map((c) => {
      const mine = perLoan.filter((l) => l.customer_id === c.id).map((l) => l.status);
      if (mine.some((s) => s === "Overdue")) return [c.id, "Overdue"];
      if (mine.some((s) => s === "Due soon")) return [c.id, "Due soon"];
      return [c.id, customerStatus(mine)];
    }),
  );
}

/** How many customers sit in each bucket, for the filter chips. */
export function statusCounts(statuses: Map<string, string>): Record<StatusFilter, number> {
  const counts: Record<StatusFilter, number> = {
    All: statuses.size,
    Active: 0,
    "Due soon": 0,
    Overdue: 0,
    Closed: 0,
    "No loan": 0,
  };
  for (const s of statuses.values())
    if (s === "Active" || s === "Due soon" || s === "Overdue" || s === "Closed" || s === "No loan")
      counts[s] += 1;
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

type Searchable = {
  name: string;
  phone?: string | null | undefined;
  alt_phone?: string | null | undefined;
  page_ref?: string | null | undefined;
  address?: string | null | undefined;
  id_proof?: string | null | undefined;
  guarantor_name?: string | null | undefined;
  guarantor_phone?: string | null | undefined;
};

const digits = (s: string) => s.replace(/\D/g, "");

/**
 * Does this customer match the search box? Matches a name, page ref, address,
 * guarantor, or ID fragment (any case) or a phone fragment typed with or without
 * spaces, dashes or a +91 prefix. An empty search matches everyone.
 */
export function matchesQuery(c: Searchable, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  if (
    [c.name, c.page_ref, c.address, c.guarantor_name, c.id_proof].some((v) =>
      (v ?? "").toLowerCase().includes(needle),
    )
  ) {
    return true;
  }
  const numbers = digits(needle);
  return (
    numbers.length > 0 &&
    [c.phone, c.alt_phone, c.guarantor_phone].some((v) => digits(v ?? "").includes(numbers))
  );
}
