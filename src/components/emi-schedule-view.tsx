import type { EmiInstallmentStatus, EmiScheduleRow } from "@/lib/emi";
import { inr } from "@/lib/emi";

function badgeClass(status: EmiInstallmentStatus): string {
  switch (status) {
    case "Paid":
      return "border-primary/25 bg-primary/10 text-primary";
    case "Overdue":
      return "border-destructive/30 bg-destructive/10 text-destructive";
    case "Due today":
    case "Due soon":
      return "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300";
    case "Partial":
      return "border-blue-500/30 bg-blue-500/10 text-blue-800 dark:text-blue-300";
    default:
      return "border-border bg-muted text-muted-foreground";
  }
}

export function EmiScheduleView({ rows }: { rows: EmiScheduleRow[] }) {
  if (!rows.length) {
    return <p className="text-sm text-muted-foreground">No installments available.</p>;
  }
  const paidCount = rows.filter((r) => r.status === "Paid").length;
  const overdueCount = rows.filter((r) => r.status === "Overdue").length;

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground tabular-nums">
        {paidCount} of {rows.length} paid
        {overdueCount > 0 ? ` · ${overdueCount} overdue` : ""}
      </p>
      <div className="max-h-72 overflow-auto rounded-xl border bg-background">
        <table className="w-full text-left text-xs tabular-nums">
          <thead className="sticky top-0 bg-muted text-[10px] uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-2.5 py-2">#</th>
              <th className="whitespace-nowrap px-2.5 py-2">Due date</th>
              <th className="whitespace-nowrap px-2.5 py-2">EMI</th>
              <th className="whitespace-nowrap px-2.5 py-2">Paid</th>
              <th className="whitespace-nowrap px-2.5 py-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.index} className="border-t">
                <td className="px-2.5 py-2 font-medium">{r.index}</td>
                <td className="whitespace-nowrap px-2.5 py-2">{r.dueDate}</td>
                <td className="whitespace-nowrap px-2.5 py-2">{inr(r.amount)}</td>
                <td className="whitespace-nowrap px-2.5 py-2">
                  {r.paidAmount > 0 ? (
                    <>
                      {inr(r.paidAmount)}
                      {r.paidOn && (
                        <span className="block text-[10px] text-muted-foreground">{r.paidOn}</span>
                      )}
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="px-2.5 py-2">
                  <span
                    className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badgeClass(r.status)}`}
                  >
                    {r.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
