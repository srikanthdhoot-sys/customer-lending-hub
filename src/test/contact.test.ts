import { describe, expect, it } from "vitest";
import {
  callHref,
  normalizeIndianPhone,
  whatsappReceiptUrl,
  whatsappReminderUrl,
} from "@/lib/contact";

describe("normalizeIndianPhone", () => {
  it("normalizes 10-digit, leading-zero, and +91 numbers", () => {
    expect(normalizeIndianPhone("9876543210")).toBe("919876543210");
    expect(normalizeIndianPhone("098765 43210")).toBe("919876543210");
    expect(normalizeIndianPhone("+91-98765-43210")).toBe("919876543210");
    expect(normalizeIndianPhone("919876543210")).toBe("919876543210");
  });

  it("returns null for empty or invalid short numbers", () => {
    expect(normalizeIndianPhone("")).toBeNull();
    expect(normalizeIndianPhone(null)).toBeNull();
    expect(normalizeIndianPhone("12345")).toBeNull();
  });
});

describe("callHref and WhatsApp links", () => {
  it("builds tel:+91 links", () => {
    expect(callHref("98765 43210")).toBe("tel:+919876543210");
    expect(callHref(null)).toBeNull();
  });

  it("builds WhatsApp reminder URL with firm, overdue, and EMI details", () => {
    const url = whatsappReminderUrl({
      phone: "+91 98765 43210",
      firmName: "RF",
      customerName: "Asha",
      emi: 2500,
      overdue: 5000,
      balance: 15000,
      nextDue: "2026-05-01",
    });
    expect(url).toContain("https://wa.me/919876543210?text=");
    const text = decodeURIComponent(url!.split("text=")[1]!);
    expect(text).toContain("Asha");
    expect(text).toContain("RF");
    expect(text).toContain("Overdue amount");
    expect(text).toContain("₹5,000");
    expect(text).toContain("₹15,000");
  });

  it("builds WhatsApp receipt URL with payment amount and closed status", () => {
    const url = whatsappReceiptUrl({
      phone: "9876543210",
      firmName: "ALF",
      customerName: "Ravi",
      amount: 10000,
      paidOn: "2026-12-28",
      balance: 0,
      note: "Full settlement",
    });
    expect(url).toContain("https://wa.me/919876543210?text=");
    const text = decodeURIComponent(url!.split("text=")[1]!);
    expect(text).toContain("Payment received by ALF");
    expect(text).toContain("₹10,000");
    expect(text).toContain("Closed");
    expect(text).toContain("Full settlement");
  });
});
