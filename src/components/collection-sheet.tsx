import { CalendarCheck2, CheckCircle2, MessageCircle, Phone } from "lucide-react";
import { callHref, whatsappReminderUrl } from "@/lib/contact";
import { ledgerForFirm, repaymentCredit, type DeviceLedger } from "@/lib/device-schema";
import { daysUntilDue, inr, loanSummary, nextDueDate } from "@/lib/emi";
import { localDate } from "@/lib/reports";

export function CollectionSheet({
  data,
  onMarkPaid,
  onClose,
}: {
  data: DeviceLedger;
  onMarkPaid: (args: { firmId: string; loanId: string; amount: number }) => void;
  onClose: () => void;
}) {
  const today = localDate();
  const todayDate = new Date(`${today}T00:00:00`);

  let collectedToday = 0;
  let cashToday = 0;
  let upiToday = 0;
  let bankToday = 0;
  let lateFeesToday = 0;

  const dueItems: {
    firmId: string;
    firmName: string;
    loanId: string;
    customerName: string;
    phone: string | null;
    pageRef: string | null;
    emi: number;
    overdue: number;
    balance: number;
    dueDate: string;
    daysDelta: number;
  }[] = [];

  for (const firm of data.firms) {
    const book = ledgerForFirm(data, firm.id);
    const custMap = new Map(book.customers.map((c) => [c.id, c]));
    for (const p of book.repayments) {
      if (p.paid_on !== today) continue;
      const fee = Math.max(0, Number(p.late_fee ?? 0));
      const amt = Number(p.amount);
      collectedToday += amt;
      lateFeesToday += fee;
      if (p.payment_mode === "cash") cashToday += amt + fee;
      else if (p.payment_mode === "upi") upiToday += amt + fee;
      else if (p.payment_mode === "bank") bankToday += amt + fee;
    }

    for (const loan of book.loans) {
      const paid = book.repayments
        .filter((p) => p.loan_id === loan.id)
        .reduce((sum, p) => sum + repaymentCredit(p), 0);
      const s = loanSummary(loan, paid, todayDate);
      if (s.balance <= 0) continue;
      const due = nextDueDate(loan, paid);
      const daysDelta = due ? daysUntilDue(due, todayDate) : 999;
      if (s.overdue > 0 || (due && daysDelta <= 0)) {
        const cust = custMap.get(loan.customer_id);
        dueItems.push({
          firmId: firm.id,
          firmName: firm.name,
          loanId: loan.id,
          customerName: cust?.name ?? "—",
          phone: cust?.phone ?? null,
          pageRef: loan.page_ref || cust?.page_ref || null,
          emi: s.emi,
          overdue: s.overdue,
          balance: s.balance,
          dueDate: due ?? today,
          daysDelta,
        });
      }
    }
  }

  dueItems.sort((a, b) => b.overdue - a.overdue || a.dueDate.localeCompare(b.dueDate));
  const totalDueNow = dueItems.reduce(
    (sum, item) => sum + (item.overdue > 0 ? item.overdue : item.emi),
    0,
  );

  return (
    <section
      aria-label="Today's collection sheet"
      className="space-y-3 rounded-2xl border border-accent bg-accent/10 p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarCheck2 className="h-4 w-4 text-primary" />
          <div>
            <h3 className="font-display text-base sm:text-lg">
              Today’s collection sheet ({today})
            </h3>
            <p className="text-[11px] text-muted-foreground">
              {dueItems.length} account{dueItems.length === 1 ? "" : "s"} due or overdue across{" "}
              {data.firms.map((f) => f.name).join(" + ")} · Target {inr(totalDueNow)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-xs font-medium text-muted-foreground underline"
        >
          Close
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs tabular-nums sm:grid-cols-4">
        <div className="rounded-xl border bg-card px-3 py-2">
          <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
            Collected today
          </span>
          <span className="font-display text-base font-semibold text-primary">
            {inr(collectedToday)}
          </span>
          {lateFeesToday > 0 && (
            <span className="block text-[10px] text-muted-foreground">
              + {inr(lateFeesToday)} late fee
            </span>
          )}
        </div>
        <div className="rounded-xl border bg-card px-3 py-2">
          <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
            Cash
          </span>
          <span className="font-display text-base font-semibold">{inr(cashToday)}</span>
        </div>
        <div className="rounded-xl border bg-card px-3 py-2">
          <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
            UPI
          </span>
          <span className="font-display text-base font-semibold">{inr(upiToday)}</span>
        </div>
        <div className="rounded-xl border bg-card px-3 py-2">
          <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
            Bank
          </span>
          <span className="font-display text-base font-semibold">{inr(bankToday)}</span>
        </div>
      </div>

      {dueItems.length === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border bg-card px-3 py-4 text-sm text-primary">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          All caught up! Nothing is due today or overdue across your firms.
        </div>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {dueItems.map((item) => {
            const tel = callHref(item.phone);
            const wa = whatsappReminderUrl({
              phone: item.phone,
              firmName: item.firmName,
              customerName: item.customerName,
              emi: item.emi,
              overdue: item.overdue,
              balance: item.balance,
              nextDue: item.dueDate,
            });
            const payAmount = Math.round(item.overdue > 0 ? item.overdue : item.emi);
            return (
              <li
                key={item.loanId}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{item.customerName}</span>
                    <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                      {item.firmName}
                    </span>
                    {item.pageRef && (
                      <span className="rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        Ref: {item.pageRef}
                      </span>
                    )}
                  </div>
                  <p className="text-xs tabular-nums text-muted-foreground">
                    {item.overdue > 0 ? (
                      <span className="font-medium text-destructive">
                        Overdue {inr(item.overdue)}
                      </span>
                    ) : (
                      <span className="font-medium text-amber-800 dark:text-amber-300">
                        Due today {inr(item.emi)}
                      </span>
                    )}{" "}
                    · EMI {inr(item.emi)} · Bal {inr(item.balance)}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onMarkPaid({ firmId: item.firmId, loanId: item.loanId, amount: payAmount })
                    }
                    className="rounded-lg bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground"
                  >
                    Mark paid
                  </button>
                  {tel && (
                    <a
                      href={tel}
                      aria-label={`Call ${item.customerName}`}
                      className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium hover:bg-muted"
                    >
                      <Phone className="h-3 w-3 text-primary" />
                      Call
                    </a>
                  )}
                  {wa && (
                    <a
                      href={wa}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`WhatsApp ${item.customerName}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300"
                    >
                      <MessageCircle className="h-3 w-3" />
                      WA
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
