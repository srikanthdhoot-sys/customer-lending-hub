import { PAYMENT_MODE_LABELS, type PaymentMode } from "./device-schema";
import { inr } from "./emi";

export type ReceiptData = {
  firmName: string;
  receiptNo?: string | null | undefined;
  customerName: string;
  customerPhone?: string | null | undefined;
  pageRef?: string | null | undefined;
  paidOn: string;
  amount: number;
  lateFee?: number | null | undefined;
  waiver?: number | null | undefined;
  paymentMode?: PaymentMode | null | undefined;
  balanceAfter: number;
  note?: string | null | undefined;
};

/** Render a crisp, branded PNG payment receipt offline using HTML5 Canvas. */
export async function renderReceiptPng(data: ReceiptData): Promise<Blob> {
  const width = 760;
  const rows: [string, string, boolean?][] = [];
  if (data.receiptNo) rows.push(["Receipt No.", data.receiptNo, true]);
  rows.push(["Date", data.paidOn]);
  rows.push(["Received From", data.customerName, true]);
  if (data.customerPhone) rows.push(["Phone", data.customerPhone]);
  if (data.pageRef) rows.push(["Page Ref", data.pageRef]);
  rows.push(["Amount Received", inr(data.amount), true]);
  if (data.paymentMode) rows.push(["Payment Mode", PAYMENT_MODE_LABELS[data.paymentMode]]);
  if ((data.lateFee ?? 0) > 0) rows.push(["Late Fee", inr(Number(data.lateFee))]);
  if ((data.waiver ?? 0) > 0) rows.push(["Discount / Waiver", inr(Number(data.waiver))]);
  rows.push([
    "Remaining Balance",
    data.balanceAfter <= 0 ? "₹0 (Closed)" : inr(data.balanceAfter),
    true,
  ]);
  if (data.note?.trim()) rows.push(["Note", data.note.trim()]);

  const headerH = 148;
  const rowH = 54;
  const footerH = 104;
  const height = headerH + 36 + rows.length * rowH + footerH;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable in this browser.");

  // Background
  ctx.fillStyle = "#faf8f2";
  ctx.fillRect(0, 0, width, height);

  // Outer border
  ctx.strokeStyle = "#d9d2c0";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, width - 4, height - 4);

  // Header band (deep green matching app theme)
  ctx.fillStyle = "#16422e";
  ctx.fillRect(0, 0, width, headerH);

  // Accent stripe
  ctx.fillStyle = "#d4a43a";
  ctx.fillRect(0, headerH - 8, width, 8);

  ctx.fillStyle = "#fdfbf5";
  ctx.font = "bold 34px Georgia, serif";
  ctx.fillText("Rameshwari Financiers", 44, 62);

  ctx.font = "600 20px system-ui, sans-serif";
  ctx.fillStyle = "#e6d29f";
  ctx.fillText(`${data.firmName}  ·  PAYMENT RECEIPT`, 44, 102);

  // Body rows
  let y = headerH + 54;
  for (const [label, value, bold] of rows) {
    ctx.fillStyle = "#5f685f";
    ctx.font = "500 20px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(label, 44, y);

    ctx.fillStyle = bold ? "#16422e" : "#1f2421";
    ctx.font = `${bold ? "700" : "500"} 22px system-ui, sans-serif`;
    ctx.textAlign = "right";
    const clipped = value.length > 34 ? `${value.slice(0, 33)}…` : value;
    ctx.fillText(clipped, width - 44, y);

    ctx.strokeStyle = "#e5dfd0";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(44, y + 18);
    ctx.lineTo(width - 44, y + 18);
    ctx.stroke();
    y += rowH;
  }

  // Footer
  ctx.textAlign = "center";
  ctx.fillStyle = "#16422e";
  ctx.font = "600 20px system-ui, sans-serif";
  ctx.fillText("Thank you for your payment!", width / 2, height - 56);

  ctx.fillStyle = "#6c736c";
  ctx.font = "400 15px system-ui, sans-serif";
  ctx.fillText(
    "This is a computer-generated receipt from Rameshwari Financiers.",
    width / 2,
    height - 28,
  );

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not create receipt image."))),
      "image/png",
    );
  });
}

export async function downloadOrShareReceipt(
  data: ReceiptData,
  preferShare = false,
): Promise<"shared" | "downloaded"> {
  const blob = await renderReceiptPng(data);
  const safeName = (data.receiptNo || `${data.customerName}-${data.paidOn}`)
    .replace(/\W+/g, "-")
    .replace(/^-+|-+$/g, "");
  const filename = `receipt-${safeName || "payment"}.png`;

  if (preferShare && typeof navigator !== "undefined" && navigator.share && navigator.canShare) {
    const file = new File([blob], filename, { type: "image/png" });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: `Payment Receipt — ${data.firmName}`,
          text: `Payment receipt of ${inr(data.amount)} from ${data.customerName} on ${data.paidOn}.`,
        });
        return "shared";
      } catch {
        // User canceled share or WebView declined; fall through to download? Only if unsupported.
        return "downloaded";
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
  return "downloaded";
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Open a clean printable HTML receipt window (supports Save as PDF on mobile & desktop). */
export function printReceipt(data: ReceiptData): void {
  const lines: [string, string][] = [];
  if (data.receiptNo) lines.push(["Receipt No.", data.receiptNo]);
  lines.push(["Date", data.paidOn]);
  lines.push(["Received From", data.customerName]);
  if (data.customerPhone) lines.push(["Phone", data.customerPhone]);
  if (data.pageRef) lines.push(["Page Ref", data.pageRef]);
  lines.push(["Amount Received", inr(data.amount)]);
  if (data.paymentMode) lines.push(["Payment Mode", PAYMENT_MODE_LABELS[data.paymentMode]]);
  if ((data.lateFee ?? 0) > 0) lines.push(["Late Fee", inr(Number(data.lateFee))]);
  if ((data.waiver ?? 0) > 0) lines.push(["Discount / Waiver", inr(Number(data.waiver))]);
  lines.push([
    "Remaining Balance",
    data.balanceAfter <= 0 ? "₹0 (Closed)" : inr(data.balanceAfter),
  ]);
  if (data.note?.trim()) lines.push(["Note", data.note.trim()]);

  const win = window.open("", "_blank", "width=480,height=640");
  if (!win) {
    window.print();
    return;
  }
  const rowsHtml = lines
    .map(
      ([k, v]) =>
        `<tr><td style="padding:10px 0;color:#555;border-bottom:1px solid #e5e0d4">${escapeHtml(k)}</td><td style="padding:10px 0;text-align:right;font-weight:600;border-bottom:1px solid #e5e0d4">${escapeHtml(v)}</td></tr>`,
    )
    .join("");
  win.document.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>Receipt ${escapeHtml(data.receiptNo ?? "")}</title></head><body style="font-family:system-ui,sans-serif;max-width:420px;margin:24px auto;padding:24px;border:2px solid #16422e;border-radius:12px"><div style="border-bottom:3px solid #d4a43a;padding-bottom:12px;margin-bottom:16px"><h1 style="margin:0;color:#16422e;font-family:Georgia,serif;font-size:24px">Rameshwari Financiers</h1><p style="margin:4px 0 0;color:#666;font-size:13px">${escapeHtml(data.firmName)} · Payment Receipt</p></div><table style="width:100%;border-collapse:collapse;font-size:14px">${rowsHtml}</table><p style="text-align:center;margin-top:20px;font-size:13px;color:#16422e;font-weight:600">Thank you for your payment!</p></body></html>`,
  );
  win.document.close();
  win.focus();
  win.print();
}
