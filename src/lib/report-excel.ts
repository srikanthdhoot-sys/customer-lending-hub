import type { Reports } from "./reports";

/** Prepare first; a separate click downloads without losing mobile user activation. */
export async function reportExcel(report: Reports): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.title = `${report.firm} ledger and reports`;
  const summary = wb.addWorksheet("Summary");
  summary.columns = [{ width: 35 }, { width: 25 }];
  summary.addRow(["Firm", report.firm]);
  summary.addRow(["Activity from", report.from]);
  summary.addRow(["Activity through / balances as of", report.to]);
  for (const [label, value] of [
    ["Lent in period", report.totals.lent],
    ["Collected in period", report.totals.collected],
    ["Outstanding as of end", report.totals.balance],
    ["Overdue as of end", report.totals.overdue],
    ["Collected — Principal (est.)", report.split.collectedPrincipal],
    ["Collected — Interest (est.)", report.split.collectedInterest],
    ["Outstanding — Principal (est.)", report.split.balancePrincipal],
    ["Outstanding — Interest (est.)", report.split.balanceInterest],
    ["Opening cash", report.cashflow.openingCash],
    ["Collected via Cash (incl. late fee)", report.cashflow.collectedCash],
    ["Collected via UPI (incl. late fee)", report.cashflow.collectedUpi],
    ["Collected via Bank (incl. late fee)", report.cashflow.collectedBank],
    ["Late fees collected", report.cashflow.lateFees],
    ["Settlement waivers / discounts", report.cashflow.waivers],
    ["Expenses in period", report.cashflow.expensesTotal],
    ["Net cash position (period)", report.cashflow.netCashPosition],
    ["Est. net operating (I + fees - exp - waivers)", report.cashflow.operatingProfitEst],
  ]) {
    summary.addRow([label, value]).getCell(2).numFmt = "₹#,##0.00";
  }
  summary.addRow(["Method", "Flat simple interest (proportional principal/interest split)"]);
  summary.addRow(["Note", "Verify cash/bank statements independently before filing accounts."]);
  function sheet(
    name: string,
    headers: string[],
    rows: (string | number)[][],
    moneyCols: number[],
  ) {
    const ws = wb.addWorksheet(name);
    ws.columns = headers.map((header) => ({
      header,
      width: header === "Loan reference" ? 38 : 24,
    }));
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
    for (const values of rows) {
      const row = ws.addRow(values);
      for (const col of moneyCols) row.getCell(col).numFmt = "₹#,##0.00";
    }
  }
  sheet(
    "Ledger",
    ["Date", "Customer", "Type", "Lent", "Collected", "Note", "Loan reference"],
    report.entries.map((e) => [e.date, e.customer, e.type, e.lent, e.collected, e.note, e.loanId]),
    [4, 5],
  );
  sheet(
    "Monthly activity",
    ["Month", "Loans issued", "Payments received", "Lent", "Collected"],
    report.monthly.map((m) => [m.month, m.loans, m.payments, m.lent, m.collected]),
    [4, 5],
  );
  sheet(
    "Overdue",
    [
      "Customer",
      "Phone",
      "Loan start",
      "Monthly EMI",
      "Paid to date",
      "Outstanding",
      "Overdue",
      "Loan reference",
      "Page ref",
    ],
    report.overdue.map((r) => [
      r.customer,
      r.phone,
      r.start,
      r.emi,
      r.paid,
      r.balance,
      r.overdue,
      r.loanId,
      r.pageRef,
    ]),
    [4, 5, 6, 7],
  );
  sheet(
    "Expenses",
    ["Date", "Category", "Mode", "Amount", "Note"],
    report.expenses.map((e) => [
      e.spent_on,
      e.category,
      e.payment_mode ? e.payment_mode.toUpperCase() : "",
      e.amount,
      e.note ?? "",
    ]),
    [4],
  );
  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export function downloadReport(blob: Blob, report: Reports) {
  const url = URL.createObjectURL(blob);
  const safeFirm = report.firm.replace(/\W+/g, "-").replace(/^-+|-+$/g, "") || "firm";
  const a = document.createElement("a");
  a.href = url;
  a.download = `${safeFirm}-reports-${report.from}-to-${report.to}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
