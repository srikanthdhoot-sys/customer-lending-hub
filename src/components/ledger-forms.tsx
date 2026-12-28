import { CalendarClock, CheckCircle2, Phone } from "lucide-react";
import { useState } from "react";
import { callHref } from "@/lib/contact";
import {
  PAYMENT_MODE_LABELS,
  PAYMENT_MODES,
  type DeviceLedger,
  type PaymentMode,
} from "@/lib/device-schema";
import { calcEmi, inr, monthsElapsed } from "@/lib/emi";
import { localDate } from "@/lib/reports";

type DeviceCustomer = DeviceLedger["customers"][number];
type DeviceLoan = DeviceLedger["loans"][number];
type DeviceRepayment = DeviceLedger["repayments"][number];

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
    page_ref: string;
    collateral_note: string;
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
  const [pageRef, setPageRef] = useState("");
  const [collateralNote, setCollateralNote] = useState("");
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
          page_ref: pageRef.trim(),
          collateral_note: collateralNote.trim(),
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

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          Loan page ref <span className="text-xs text-muted-foreground">(optional)</span>
          <input
            name="page_ref"
            value={pageRef}
            onChange={(e) => setPageRef(e.target.value)}
            placeholder="e.g. Book 2, p. 18"
            maxLength={100}
            className={field}
          />
        </label>
        <label className="text-sm">
          Device / collateral note <span className="text-xs text-muted-foreground">(optional)</span>
          <input
            name="collateral_note"
            value={collateralNote}
            onChange={(e) => setCollateralNote(e.target.value)}
            placeholder="Phone model, IMEI, bike no., remarks"
            maxLength={300}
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
              <p className="pb-2 text-xs tabular-nums text-muted-foreground">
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
        <p className="text-xs tabular-nums text-muted-foreground">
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

export function EditLoanPanel({
  loan,
  busy,
  onSave,
}: {
  loan: DeviceLoan;
  busy: boolean;
  onSave: (payload: {
    customer_id: string;
    principal: number;
    annual_rate: number;
    months: number;
    start_date: string;
    page_ref: string;
    collateral_note: string;
  }) => void;
}) {
  return (
    <form
      key={loan.id}
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const g = (k: string) => String(f.get(k) ?? "").trim();
        onSave({
          customer_id: loan.customer_id,
          principal: Number(g("principal")),
          annual_rate: Number(g("rate")),
          months: Number(g("months")),
          start_date: g("start"),
          page_ref: g("page_ref"),
          collateral_note: g("collateral_note"),
        });
      }}
    >
      <label className="text-xs font-medium">
        Amount (₹)
        <input
          name="principal"
          type="number"
          min="1"
          required
          defaultValue={loan.principal}
          className={field}
        />
      </label>
      <label className="text-xs font-medium">
        Interest % / year
        <input
          name="rate"
          type="number"
          step="0.01"
          min="0"
          required
          defaultValue={loan.annual_rate}
          className={field}
        />
      </label>
      <label className="text-xs font-medium">
        Months
        <input
          name="months"
          type="number"
          min="1"
          required
          defaultValue={loan.months}
          className={field}
        />
      </label>
      <label className="text-xs font-medium">
        Start date
        <input name="start" type="date" required defaultValue={loan.start_date} className={field} />
      </label>
      <label className="text-xs font-medium">
        Loan page ref
        <input
          name="page_ref"
          defaultValue={loan.page_ref ?? ""}
          placeholder="e.g. Book 2, p. 18"
          maxLength={100}
          className={field}
        />
      </label>
      <label className="text-xs font-medium">
        Device / collateral note
        <input
          name="collateral_note"
          defaultValue={loan.collateral_note ?? ""}
          placeholder="Phone model, IMEI, bike no."
          maxLength={300}
          className={field}
        />
      </label>
      <div className="sm:col-span-2">
        <button
          disabled={busy}
          className="rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground disabled:opacity-50"
        >
          Save loan changes
        </button>
      </div>
    </form>
  );
}

export function PaymentFormPanel({
  title,
  subtitle,
  defaultAmount,
  defaultDate,
  defaultMode,
  defaultReceiptNo,
  defaultLateFee,
  defaultWaiver,
  defaultNote,
  settleBalance,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
}: {
  title: string;
  subtitle: string;
  defaultAmount: number;
  defaultDate?: string | undefined;
  defaultMode?: PaymentMode | null | undefined;
  defaultReceiptNo?: string | null | undefined;
  defaultLateFee?: number | null | undefined;
  defaultWaiver?: number | null | undefined;
  defaultNote?: string | null | undefined;
  settleBalance?: number | undefined;
  submitLabel: string;
  busy: boolean;
  onSubmit: (payload: {
    amount: number;
    paid_on: string;
    payment_mode: PaymentMode;
    receipt_no: string;
    late_fee: number;
    waiver: number;
    note: string;
  }) => void;
  onCancel: () => void;
}) {
  const [amount, setAmount] = useState(String(Math.round(defaultAmount)));
  const [paidOn, setPaidOn] = useState(defaultDate || localDate());
  const [mode, setMode] = useState<PaymentMode>(defaultMode ?? "cash");
  const [receiptNo, setReceiptNo] = useState(defaultReceiptNo ?? "");
  const [lateFee, setLateFee] = useState(defaultLateFee ? String(defaultLateFee) : "");
  const [waiver, setWaiver] = useState(defaultWaiver ? String(defaultWaiver) : "");
  const [note, setNote] = useState(defaultNote ?? "");

  return (
    <section className="rounded-2xl border border-primary/30 bg-card p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-lg">{title}</h3>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {settleBalance !== undefined && settleBalance > 0 && (
            <button
              type="button"
              onClick={() => {
                setAmount(String(Math.round(settleBalance)));
                setNote("Full settlement");
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-1 text-xs font-medium text-primary"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Settle full balance ({inr(settleBalance)})
            </button>
          )}
          <button
            type="button"
            onClick={onCancel}
            className="text-xs text-muted-foreground underline"
          >
            Cancel
          </button>
        </div>
      </div>

      <form
        className="mt-3 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const amt = Number(amount);
          if (!Number.isFinite(amt) || amt <= 0) return;
          onSubmit({
            amount: amt,
            paid_on: paidOn,
            payment_mode: mode,
            receipt_no: receiptNo.trim(),
            late_fee: Number(lateFee) > 0 ? Number(lateFee) : 0,
            waiver: Number(waiver) > 0 ? Number(waiver) : 0,
            note: note.trim(),
          });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm">
            Amount received (₹)
            <input
              type="number"
              min="1"
              step="any"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={field}
            />
          </label>
          <label className="text-sm">
            Date
            <input
              type="date"
              required
              value={paidOn}
              onChange={(e) => setPaidOn(e.target.value)}
              className={field}
            />
          </label>
          <div className="text-sm">
            <span className="block">Payment mode</span>
            <div className="mt-1 grid grid-cols-3 gap-1.5">
              {PAYMENT_MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => setMode(m)}
                  className={`rounded-lg border px-2 py-2 text-xs font-medium transition-colors ${
                    mode === m
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-input bg-background hover:bg-muted"
                  }`}
                >
                  {PAYMENT_MODE_LABELS[m]}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <label className="text-xs font-medium">
            Receipt # (auto)
            <input
              value={receiptNo}
              onChange={(e) => setReceiptNo(e.target.value)}
              placeholder="Auto-generated"
              maxLength={64}
              className={field}
            />
          </label>
          <label className="text-xs font-medium">
            Late fee (₹)
            <input
              type="number"
              min="0"
              step="any"
              value={lateFee}
              onChange={(e) => setLateFee(e.target.value)}
              placeholder="0"
              className={field}
            />
          </label>
          <label className="text-xs font-medium">
            Discount / waiver (₹)
            <input
              type="number"
              min="0"
              step="any"
              value={waiver}
              onChange={(e) => setWaiver(e.target.value)}
              placeholder="0"
              className={field}
            />
          </label>
          <label className="text-xs font-medium">
            Note
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Remarks"
              maxLength={300}
              className={field}
            />
          </label>
        </div>

        {Number(waiver) > 0 && (
          <p className="text-xs text-primary">
            Total credit toward loan balance:{" "}
            <strong>{inr((Number(amount) || 0) + (Number(waiver) || 0))}</strong> (includes{" "}
            {inr(Number(waiver))} discount/waiver)
          </p>
        )}

        <button
          disabled={busy}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground max-sm:w-full disabled:opacity-50"
        >
          {submitLabel}
        </button>
      </form>
    </section>
  );
}

export type { DeviceRepayment };
