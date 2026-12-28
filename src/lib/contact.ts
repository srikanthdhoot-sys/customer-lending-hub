import { inr } from "./emi";

/**
 * Normalize Indian phone numbers to E.164 digits without '+' (e.g. "919876543210").
 * Handles 10-digit numbers, leading 0, +91 / 91 prefixes, spaces, and dashes.
 * Returns null if fewer than 10 digits or invalid.
 */
export function normalizeIndianPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }
  if (digits.length === 10) {
    return `91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits;
  }
  // Fall back for other valid international numbers (11–15 digits) without stripping.
  if (digits.length >= 11 && digits.length <= 15) {
    return digits;
  }
  return null;
}

/** One-tap tel: link for dialing a customer directly from mobile or desktop. */
export function callHref(phone: string | null | undefined): string | null {
  const normalized = normalizeIndianPhone(phone);
  return normalized ? `tel:+${normalized}` : null;
}

function waUrl(phone: string | null | undefined, message: string): string | null {
  const normalized = normalizeIndianPhone(phone);
  if (!normalized) return null;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

/** Pre-filled WhatsApp payment reminder link with firm, customer, and due/overdue details. */
export function whatsappReminderUrl({
  phone,
  firmName,
  customerName,
  emi,
  overdue,
  balance,
  nextDue,
}: {
  phone: string | null | undefined;
  firmName: string;
  customerName: string;
  emi: number;
  overdue: number;
  balance: number;
  nextDue?: string | null;
}): string | null {
  const lines = [`Namaste ${customerName},`, `Reminder from ${firmName}:`];
  if (overdue > 0) {
    lines.push(`Overdue amount: ${inr(overdue)}`);
    lines.push(`Monthly EMI: ${inr(emi)}`);
  } else if (nextDue) {
    lines.push(`Upcoming EMI of ${inr(emi)} is due on ${nextDue}.`);
  } else {
    lines.push(`Monthly EMI: ${inr(emi)}`);
  }
  if (balance > 0) {
    lines.push(`Remaining balance: ${inr(balance)}`);
  }
  lines.push("Please arrange the payment at your earliest convenience. Thank you.");
  return waUrl(phone, lines.join("\n"));
}

/** Pre-filled WhatsApp payment receipt link after recording a repayment. */
export function whatsappReceiptUrl({
  phone,
  firmName,
  customerName,
  amount,
  paidOn,
  balance,
  note,
  receiptNo,
  paymentMode,
  lateFee,
  waiver,
  pageRef,
}: {
  phone: string | null | undefined;
  firmName: string;
  customerName: string;
  amount: number;
  paidOn: string;
  balance: number;
  note?: string | null | undefined;
  receiptNo?: string | null | undefined;
  paymentMode?: string | null | undefined;
  lateFee?: number | null | undefined;
  waiver?: number | null | undefined;
  pageRef?: string | null | undefined;
}): string | null {
  const lines = [`Namaste ${customerName},`, `Payment received by ${firmName}.`];
  if (receiptNo?.trim()) lines.push(`Receipt #: ${receiptNo.trim()}`);
  if (pageRef?.trim()) lines.push(`Page Ref: ${pageRef.trim()}`);
  lines.push(`Amount: ${inr(amount)}`);
  if (paymentMode?.trim()) lines.push(`Mode: ${paymentMode.toUpperCase()}`);
  if ((lateFee ?? 0) > 0) lines.push(`Late fee: ${inr(Number(lateFee))}`);
  if ((waiver ?? 0) > 0) lines.push(`Discount / waiver: ${inr(Number(waiver))}`);
  lines.push(`Date: ${paidOn}`);
  lines.push(`Remaining balance: ${balance <= 0 ? "₹0 (Closed)" : inr(balance)}`);
  if (note?.trim()) {
    lines.push(`Note: ${note.trim()}`);
  }
  lines.push("Thank you!");
  return waUrl(phone, lines.join("\n"));
}
