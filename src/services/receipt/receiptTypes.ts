export type PaperSize = "58mm" | "80mm" | "A4" | "Short";

export const PAPER_SIZES: { key: PaperSize; label: string; sub: string }[] = [
  { key: "58mm", label: '58mm Thermal', sub: "Portable Bluetooth printers" },
  { key: "80mm", label: '80mm Thermal', sub: "Standard counter-top thermal (default)" },
  { key: "A4", label: 'A4 Bond Paper', sub: "Regular inkjet / laser printer" },
  { key: "Short", label: 'Short Bond', sub: "Short bond / Letter (PH standard)" },
];

export type PaperSpec = {
  charW: number;
  fontSize: number;
  widthPx: number;   // HTML receipt width in px
  pageWidth?: string; // CSS standard paper sizes (like "A4", "Letter")
};

export const PAPER_SPECS: Record<string, PaperSpec> = {
  "58mm": { charW: 32, fontSize: 13, widthPx: 220 },
  "80mm": { charW: 48, fontSize: 14, widthPx: 300 },
  "Short": { charW: 60, fontSize: 16, widthPx: 600, pageWidth: "8.5in 11in" },
  "A4":    { charW: 60, fontSize: 16, widthPx: 600, pageWidth: "A4" },
};

export type ReceiptLine = {
  name: string;
  qty: number;
  unit: string;
  unitPriceCents: number;
};

export type ReceiptData = {
  businessName: string;
  businessAddress?: string;
  businessPhone?: string;
  receiptFooter?: string;
  receiptNo: string;
  datetime: Date;
  lines: ReceiptLine[];
  /** Gross subtotal BEFORE any discount or VAT removal. Must equal the sum of `lines`. */
  subtotalCents: number;
  /** Net amount actually due. Defaults to subtotalCents when omitted (no discounts). */
  totalCents?: number;
  paymentType: "CASH" | "CASHLESS" | "UTANG";
  cashReceivedCents?: number;
  changeCents?: number;
  cashlessRef?: string;
  customerName?: string;
  paperSize?: PaperSize;

  scPwdId?: string | null;
  scPwdName?: string | null;
  vatExemptCents?: number;
  vatAmountCents?: number;
  scPwdDiscountCents?: number;
  /**
   * Base (non-SC/PWD) discount actually applied. Persisted as part of
   * discount_total_cents, but must be passed in explicitly: deriving it by
   * subtraction absorbs it into the VAT-removal line and the slip then prints a
   * wrong VAT figure with the discount line missing.
   */
  baseDiscountCents?: number;

  birTin?: string;
  birVatStatus?: string;
  birPtuNo?: string;
  birSerialNo?: string;
  birAccNo?: string;

  // ✅ BIR compliance: Machine Identification Number
  birMin?: string;

  // ✅ BIR compliance: flag when this is a reprint (for audit logging)
  reprint?: boolean;

  // BIR Mode Toggle
  birModeEnabled?: boolean;
};
