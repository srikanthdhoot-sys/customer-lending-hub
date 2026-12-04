import { loanSummary } from "./emi";

type Loan = { principal: number; annual_rate: number; months: number; start_date: string };
type Pay = { amount: number; paid_on: string; note: string | null };

export async function exportStatement(customer: string, loan: Loan, pays: Pay[]) {
  const ExcelJS = (await import("exceljs")).default;
  const paid = pays.reduce((s, p) => s + p.amount, 0);
  const s = loanSummary(loan, paid);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Statement");
  const money = "₹#,##0.00";
  ws.columns = [{ width: 22 }, { width: 18 }, { width: 18 }, { width: 30 }];
  ws.addRow(["Rameshwari Financiers"]).font = { bold: true, size: 14 };
  ws.addRow(["Loan statement", new Date().toLocaleDateString("en-IN")]);
  ws.addRow([]);
  const info: [string, number | string, boolean][] = [
    ["Customer", customer, false], ["Start date", loan.start_date, false],
    ["Loan amount", loan.principal, true], ["Interest (simple) % / year", loan.annual_rate, false],
    ["Months", loan.months, false], ["Monthly EMI", s.emi, true], ["Total payable", s.total, true],
    ["Total paid", s.paid, true], ["Balance", s.balance, true], ["Overdue now", s.overdue, true],
  ];
  for (const [k, v, m] of info) {
    const r = ws.addRow([k, v]);
    r.getCell(1).font = { bold: true };
    if (m) r.getCell(2).numFmt = money;
  }
  ws.addRow([]);
  const h = ws.addRow(["Date", "Amount paid", "Balance after", "Note"]);
  h.font = { bold: true };
  let bal = s.total;
  for (const p of [...pays].sort((a, b) => a.paid_on.localeCompare(b.paid_on))) {
    bal -= p.amount;
    const r = ws.addRow([p.paid_on, p.amount, Math.max(0, bal), p.note ?? ""]);
    r.getCell(2).numFmt = money;
    r.getCell(3).numFmt = money;
  }
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `statement-${customer.replace(/\W+/g, "-")}-${loan.start_date}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
