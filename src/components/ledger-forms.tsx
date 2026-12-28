import { CalendarClock, Phone } from "lucide-react";
import { useState } from "react";
import { callHref } from "@/lib/contact";
import type { DeviceLedger } from "@/lib/device-schema";
import { calcEmi, inr, monthsElapsed } from "@/lib/emi";
import { localDate } from "@/lib/reports";

type DeviceCustomer = DeviceLedger["customers"][number];

const field = "mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm";

export function CustomerFormFields({ defaults }: { defaults?: DeviceCustomer }) {
  const altTel = callHref(defaults?.alt_phone);
  const guarantorTel = callHref(defaults?.guarantor_phone);

  return (
    <>
      <label className="text-sm">
        Name <span className="text-destructive">*</span>
        <input name="name" defaultValue={defaults?.name ?? ""} required className={field} />
      </label>
      <label className="text-sm">
        Page / ledger ref
        <input
          name="page_ref"
          defaultValue={defaults?.page_ref ?? ""}
          placeholder="e.g. Book 1, p. 45"
          maxLength={100}
          className={field}
        />
      </label>
      <label className="text-sm">
        Phone
        <input
          name="phone"
          defaultValue={defaults?.phone ?? ""}
          placeholder="10-digit mobile"
          maxLength={300}
          className={field}
        />
      </label>
      <label className="text-sm">
        <span className="flex items-center justify-between gap-2">
          <span>Alternate phone</span>
          {altTel && (
            <a
              href={altTel}
              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-primary underline"
            >
              <Phone className="h-3 w-3" />
              Call
            </a>
          )}
        </span>
        <input
          name="alt_phone"
          defaultValue={defaults?.alt_phone ?? ""}
          placeholder="Family / secondary"
          maxLength={100}
          className={field}
        />
      </label>
      <label className="text-sm">
        Address
        <input
          name="address"
          defaultValue={defaults?.address ?? ""}
          placeholder="Area / city"
          maxLength={300}
          className={field}
        />
      </label>
      <label className="text-sm">
        ID proof / ref
        <input
          name="id_proof"
          defaultValue={defaults?.id_proof ?? ""}
          placeholder="e.g. Aadhaar XXXX-1234 / PAN"
          maxLength={200}
          className={field}
        />
      </label>
      <label className="text-sm">
        Guarantor / reference
        <input
          name="guarantor_name"
          defaultValue={defaults?.guarantor_name ?? ""}
          placeholder="Reference person name"
          maxLength={200}
          className={field}
        />
      </label>
      <label className="text-sm">
        <span className="flex items-center justify-between gap-2">
          <span>Guarantor phone</span>
          {guarantorTel && (
            <a
              href={guarantorTel}
              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-primary underline"
            >
              <Phone className="h-3 w-3" />
              Call
            </a>
          )}
        </span>
        <input
          name="guarantor_phone"
          defaultValue={defaults?.guarantor_phone ?? ""}
          placeholder="Guarantor mobile"
          maxLength={100}
          className={field}
        />
      </label>
      <label className="text-sm">
        Notes
        <input
          name="notes"
          defaultValue={defaults?.notes ?? ""}
          placeholder="Occupation, item, remarks"
          maxLength={500}
          className={field}
        />
      </label>
    </>
  );
}

export function readCustomerForm(get: (key: string) => string) {
  return {
    name: get("name"),
    phone: get("phone"),
    address: get("address"),
    page_ref: get("page_ref"),
    alt_phone: get("alt_phone"),
    id_proof: get("id_proof"),
    guarantor_name: get("guarantor_name"),
    guarantor_phone: get("guarantor_phone"),
    notes: get("notes"),
  };
}

export function AddLoanPanel({
  customers,
  defaultCustomerId,
  busy,
  onSubmit,
  onCancel,
}: {
  customers: DeviceCustomer[];
  defaultCustomerId: string;
  busy: boolean;
  onSubmit: (payload: {
    customer_id: string;
    principal: number;
    annual_rate: number;
    months: number;
    start_date: string;
    emis_paid: number;
  }) => void;
  onCancel: () => void;
}) {
  const today = localDate();
  const [customerId, setCustomerId] = useState(defaultCustomerId || customers[0]?.id || "");
  const [principal, setPrincipal] = useState("");
  const [rate, setRate] = useState("12");
  const [months, setMonths] = useState("12");
  const [startDate, setStartDate] = useState(today);
  const [emisPaid, setEmisPaid] = useState("0");

  const numPrincipal = Number(principal) || 0;
  const numRate = Math.max(0, Number(rate) || 0);
  const numMonths = Math.max(1, Math.floor(Number(months) || 0));
  const isBackdated = Boolean(startDate) && startDate < today;
  const elapsed = isBackdated ? monthsElapsed(startDate) : 0;
  const suggestedDue = Math.min(elapsed, numMonths);
  const emi = numPrincipal > 0 ? calcEmi(numPrincipal, numRate, numMonths) : 0;
  const totalPayable = emi * numMonths;
  const rawPaidCount = Number(emisPaid);
  const validPaidCount =
    isBackdated && Number.isInteger(rawPaidCount) && rawPaidCount >= 0 && rawPaidCount <= numMonths
      ? rawPaidCount
      : 0;
  const paidEstimate = validPaidCount * emi;
  const balanceEstimate = Math.max(0, totalPayable - paidEstimate);
  const paidError =
    isBackdated &&
    emisPaid.trim() !== "" &&
    (!Number.isInteger(rawPaidCount) || rawPaidCount < 0 || rawPaidCount > numMonths)
      ? `Enter a whole number between 0 and ${numMonths}.`
      : "";

  return (
    <form
      className="mt-4 space-y-4 rounded-xl border bg-card p-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (paidError || !customerId || numPrincipal <= 0) return;
        onSubmit({
          customer_id: customerId,
          principal: numPrincipal,
          annual_rate: numRate,
          months: numMonths,
          start_date: startDate,
          emis_paid: isBackdated ? validPaidCount : 0,
        });
      }}
    >
      <div className="grid gap-3 md:grid-cols-5">
        <label className="text-sm">
          Customer
          <select
            name="customer"
            required
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            className={field}
          >
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.page_ref ? ` (${c.page_ref})` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Amount (₹)
          <input
            name="principal"
            type="number"
            min="1"
            required
            value={principal}
            onChange={(e) => setPrincipal(e.target.value)}
            className={field}
          />
        </label>
        <label className="text-sm">
          Interest % / year
          <input
            name="rate"
            type="number"
            step="0.01"
            min="0"
            required
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            className={field}
          />
        </label>
        <label className="text-sm">
          Months
          <input
            name="months"
            type="number"
            min="1"
            required
            value={months}
            onChange={(e) => {
              setMonths(e.target.value);
              const maxM = Math.max(1, Math.floor(Number(e.target.value) || 1));
              if (Number(emisPaid) > maxM) setEmisPaid(String(maxM));
            }}
            className={field}
          />
        </label>
        <label className="text-sm">
          Start date
          <input
            name="start"
            type="date"
            required
            value={startDate}
            onChange={(e) => {
              const nextDate = e.target.value;
              setStartDate(nextDate);
              if (nextDate >= today) setEmisPaid("0");
            }}
            className={field}
          />
        </label>
      </div>

      {isBackdated && (
        <div className="space-y-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Backdated loan — how many EMIs are already paid?
                </p>
                <p className="text-xs text-muted-foreground">
                  {suggestedDue > 0
                    ? `${suggestedDue} EMI${suggestedDue === 1 ? "" : "s"} would be due by today`
                    : "Start date is before today"}
                  {emi > 0 ? ` · Monthly EMI ${inr(emi)}` : ""}
                </p>
              </div>
            </div>
            {suggestedDue > 0 && (
              <button
                type="button"
                onClick={() => setEmisPaid(String(suggestedDue))}
                className="rounded-lg border border-amber-600/40 bg-card px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-muted dark:text-amber-200"
              >
                Fill {suggestedDue} due
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <label className="w-40 text-sm">
              EMIs paid (0–{numMonths})
              <input
                name="emis_paid"
                type="number"
                min={0}
                max={numMonths}
                step={1}
                value={emisPaid}
                onChange={(e) => setEmisPaid(e.target.value)}
                className={field}
              />
            </label>
            {emi > 0 && !paidError && (
              <p className="pb-2 text-xs text-muted-foreground tabular-nums">
                {validPaidCount > 0 ? (
                  <>
                    Will record <strong>{validPaidCount}</strong> backdated payment
                    {validPaidCount === 1 ? "" : "s"} ({inr(paidEstimate)}) ·{" "}
                    {validPaidCount === numMonths ? (
                      <strong>Loan will be Closed</strong>
                    ) : (
                      <>Balance {inr(balanceEstimate)}</>
                    )}
                  </>
                ) : (
                  <>0 payments recorded now · Total payable {inr(totalPayable)}</>
                )}
              </p>
            )}
          </div>
          {paidError && (
            <p role="alert" className="text-xs text-destructive">
              {paidError}
            </p>
          )}
        </div>
      )}

      {!isBackdated && emi > 0 && (
        <p className="text-xs text-muted-foreground tabular-nums">
          Monthly EMI: <strong>{inr(emi)}</strong> · Total payable:{" "}
          <strong>{inr(totalPayable)}</strong>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          disabled={busy || Boolean(paidError)}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          {isBackdated && validPaidCount > 0
            ? `Save loan + ${validPaidCount} EMI${validPaidCount === 1 ? "" : "s"} paid`
            : "Save loan"}
        </button>
        <button type="button" onClick={onCancel} className="text-sm text-muted-foreground">
          Cancel
        </button>
      </div>
    </form>
  );
}
