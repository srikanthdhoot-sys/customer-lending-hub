import { loanSummary, splitPrincipalInterest } from "./emi";

type Loan = {
  principal: number;
  annual_rate: number;
  months: number;
  start_date: string;
  page_ref?: string | null | undefined;
  collateral_note?: string | null | undefined;
};
type Pay = {
  amount: number;
  waiver?: number | null | undefined;
  late_fee?: number | null | undefined;
  payment_mode?: string | null | undefined;
  receipt_no?: string | null | undefined;
  paid_on: string;
  note: string | null;
};

type Cust = {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  page_ref?: string | null | undefined;
  alt_phone?: string | null | undefined;
  id_proof?: string | null | undefined;
  guarantor_name?: string | null | undefined;
  guarantor_phone?: string | null | undefined;
  notes?: string | null | undefined;
};
type Ln = {
  id: string;
  customer_id: string;
  principal: number;
  annual_rate: number;
  months: number;
  start_date: string;
  page_ref?: string | null | undefined;
  collateral_note?: string | null | undefined;
};
type Py = { loan_id: string; amount: number; waiver?: number | null | undefined };

const money = "₹#,##0.00";

/** Minimal shape of an ExcelJS workbook, so this file needs no exceljs types. */
type Wb = { xlsx: { writeBuffer(): Promise<BlobPart> } };

/** Writes the workbook out and starts the browser download. */
async function saveWorkbook(wb: Wb, filename: string) {
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Loan status: paid off, behind on the EMIs due so far, or on track. */
export function loanStatus(s: {
  balance: number;
  overdue: number;
}): "Closed" | "Overdue" | "Active" {
  if (s.balance <= 0) return "Closed";
  return s.overdue > 0 ? "Overdue" : "Active";
}

/** A customer's overall status across every loan they have. */
export function customerStatus(statuses: string[]): string {
  if (!statuses.length) return "No loan";
  if (statuses.some((s) => s === "Overdue")) return "Overdue";
  return statuses.every((s) => s === "Closed") ? "Closed" : "Active";
}

export async function exportStatement(
  customer: string,
  loan: Loan,
  pays: Pay[],
  firmName = "Rameshwari Financiers",
) {
  const ExcelJS = (await import("exceljs")).default;
  const paid = pays.reduce((s, p) => s + p.amount + Math.max(0, Number(p.waiver ?? 0)), 0);
  const s = loanSummary(loan, paid);
  const wb = new ExcelJS.Workbook();
  wb.title = firmName;
  const ws = wb.addWorksheet("Statement");
  ws.columns = [{ width: 24 }, { width: 18 }, { width: 18 }, { width: 32 }];
  ws.addRow([firmName]).font = { bold: true, size: 14 };
  ws.addRow(["Loan statement", new Date().toLocaleDateString("en-IN")]);
  ws.addRow([]);
  const split = splitPrincipalInterest(loan.principal, loan.annual_rate, loan.months, paid);
  const info: [string, number | string, boolean][] = [
    ["Customer", customer, false],
    ...(loan.page_ref
      ? [["Loan page ref", loan.page_ref, false] as [string, string, boolean]]
      : []),
    ...(loan.collateral_note
      ? [["Collateral / device", loan.collateral_note, false] as [string, string, boolean]]
      : []),
    ["Start date", loan.start_date, false],
    ["Loan amount (Principal)", loan.principal, true],
    ["Total interest (flat simple)", split.totalInterest, true],
    ["Interest (simple) % / year", loan.annual_rate, false],
    ["Months", loan.months, false],
    ["Monthly EMI", s.emi, true],
    ["Total payable", s.total, true],
    ["Total credited (incl. waivers)", s.paid, true],
    ["Paid (Principal)", split.paidPrincipal, true],
    ["Paid (Interest)", split.paidInterest, true],
    ["Balance", s.balance, true],
    ["Balance (Principal)", split.balancePrincipal, true],
    ["Balance (Interest)", split.balanceInterest, true],
    ["Overdue now", s.overdue, true],
  ];
  for (const [k, v, m] of info) {
    const r = ws.addRow([k, v]);
    r.getCell(1).font = { bold: true };
    if (m) r.getCell(2).numFmt = money;
  }
  ws.addRow([]);
  const h = ws.addRow(["Date", "Amount paid", "Balance after", "Details"]);
  h.font = { bold: true };
  let bal = s.total;
  for (const p of [...pays].sort((a, b) => a.paid_on.localeCompare(b.paid_on))) {
    bal -= p.amount + Math.max(0, Number(p.waiver ?? 0));
    const detail = [
      p.receipt_no ? `#${p.receipt_no}` : "",
      p.payment_mode ? p.payment_mode.toUpperCase() : "",
      (p.late_fee ?? 0) > 0 ? `Late fee ₹${p.late_fee}` : "",
      (p.waiver ?? 0) > 0 ? `Waiver ₹${p.waiver}` : "",
      p.note ?? "",
    ]
      .filter(Boolean)
      .join(" · ");
    const r = ws.addRow([p.paid_on, p.amount, Math.max(0, bal), detail]);
    r.getCell(2).numFmt = money;
    r.getCell(3).numFmt = money;
  }
  await saveWorkbook(
    wb,
    `statement-${firmName.replace(/\W+/g, "-")}-${customer.replace(/\W+/g, "-")}-${loan.start_date}.xlsx`,
  );
}

/** One workbook: every customer with their loan status, plus a loan-by-loan sheet. */
export async function exportAllCustomers(
  customers: Cust[],
  loans: Ln[],
  pays: Py[],
  firmName = "Rameshwari Financiers",
) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.title = firmName;

  const perLoan = loans.map((loan) => {
    const paid = pays
      .filter((p) => p.loan_id === loan.id)
      .reduce((t, p) => t + Number(p.amount), 0);
    const s = loanSummary(loan, paid);
    return { loan, s, status: loanStatus(s) };
  });
  const nameOf = (id: string) => customers.find((c) => c.id === id)?.name ?? "—";

  const ws = wb.addWorksheet("Customers");
  ws.columns = [
    { header: "Customer", key: "name", width: 26 },
    { header: "Page ref", key: "page_ref", width: 14 },
    { header: "Phone", key: "phone", width: 16 },
    { header: "Alt phone", key: "alt_phone", width: 16 },
    { header: "Address", key: "address", width: 28 },
    { header: "ID proof", key: "id_proof", width: 18 },
    { header: "Guarantor", key: "guarantor_name", width: 20 },
    { header: "Guarantor phone", key: "guarantor_phone", width: 16 },
    { header: "Notes", key: "notes", width: 28 },
    { header: "Loans", key: "loans", width: 8 },
    { header: "Total lent", key: "lent", width: 15 },
    { header: "Total paid", key: "paid", width: 15 },
    { header: "Balance", key: "balance", width: 15 },
    { header: "Overdue now", key: "overdue", width: 15 },
    { header: "Loan status", key: "status", width: 14 },
  ];
  ws.getRow(1).font = { bold: true };

  const total = { lent: 0, paid: 0, balance: 0, overdue: 0 };
  for (const c of customers) {
    const mine = perLoan.filter((l) => l.loan.customer_id === c.id);
    const lent = mine.reduce((t, l) => t + Number(l.loan.principal), 0);
    const paid = mine.reduce((t, l) => t + l.s.paid, 0);
    const balance = mine.reduce((t, l) => t + l.s.balance, 0);
    const overdue = mine.reduce((t, l) => t + l.s.overdue, 0);
    total.lent += lent;
    total.paid += paid;
    total.balance += balance;
    total.overdue += overdue;
    const r = ws.addRow({
      name: c.name,
      page_ref: c.page_ref ?? "",
      phone: c.phone ?? "",
      alt_phone: c.alt_phone ?? "",
      address: c.address ?? "",
      id_proof: c.id_proof ?? "",
      guarantor_name: c.guarantor_name ?? "",
      guarantor_phone: c.guarantor_phone ?? "",
      notes: c.notes ?? "",
      loans: mine.length,
      lent,
      paid,
      balance,
      overdue,
      status: customerStatus(mine.map((l) => l.status)),
    });
    for (const col of [11, 12, 13, 14]) r.getCell(col).numFmt = money;
    r.getCell(15).font = { bold: true };
  }
  const sum = ws.addRow({
    name: "Total",
    loans: perLoan.length,
    lent: total.lent,
    paid: total.paid,
    balance: total.balance,
    overdue: total.overdue,
  });
  sum.font = { bold: true };
  for (const col of [11, 12, 13, 14]) sum.getCell(col).numFmt = money;

  const ls = wb.addWorksheet("Loans");
  ls.columns = [
    { header: "Customer", key: "name", width: 26 },
    { header: "Start date", key: "start", width: 13 },
    { header: "Months", key: "months", width: 9 },
    { header: "Rate % / yr", key: "rate", width: 11 },
    { header: "Amount", key: "principal", width: 15 },
    { header: "Monthly EMI", key: "emi", width: 15 },
    { header: "Paid", key: "paid", width: 15 },
    { header: "Balance", key: "balance", width: 15 },
    { header: "Overdue now", key: "overdue", width: 15 },
    { header: "Loan status", key: "status", width: 14 },
  ];
  ls.getRow(1).font = { bold: true };
  for (const { loan, s, status } of perLoan) {
    const r = ls.addRow({
      name: nameOf(loan.customer_id),
      start: loan.start_date,
      months: loan.months,
      rate: Number(loan.annual_rate),
      principal: Number(loan.principal),
      emi: s.emi,
      paid: s.paid,
      balance: s.balance,
      overdue: s.overdue,
      status,
    });
    for (const col of [5, 6, 7, 8, 9]) r.getCell(col).numFmt = money;
    r.getCell(10).font = { bold: true };
  }

  const stamp = new Date().toISOString().slice(0, 10);
  await saveWorkbook(wb, ` ${firmName.replace(/\W+/g, "-")}-customers-${stamp}.xlsx`.trim());
}
