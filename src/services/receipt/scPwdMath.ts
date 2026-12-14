// src/services/receipt/scPwdMath.ts
export type BirVatStatus = "VAT" | "NON-VAT";

export interface ScPwdTotalsInput {
  subtotalCents: number;
  vatStatus: BirVatStatus;
  applyScPwd: boolean;
  baseDiscountCents?: number;
}

export interface ScPwdTotals {
  vatExemptCents: number;
  vatAmountCents: number;
  vatRemovedCents: number;
  scPwdDiscountCents: number;
  baseDiscountCents: number;
  discountTotalCents: number;
  totalCents: number;
}

export interface StoredScPwdInput {
  subtotalCents: number;
  vatExemptCents: number;
  discountTotalCents: number;
  scPwdId: string | null | undefined;
}

export interface StoredScPwdBreakdown {
  vatExemptCents: number | undefined;
  vatRemovedCents: number;
  scPwdDiscountCents: number;
  baseDiscountCents: number;
}

/**
 * Computes BIR-compliant totals for VAT and NON-VAT stores with optional SC/PWD discount.
 * NON-VAT stores never deduct 12% VAT; the 20% discount applies directly to shelf subtotal.
 */
export function computeScPwdTotals(input: ScPwdTotalsInput): ScPwdTotals {
  const baseDiscountCents = Math.max(0, input.baseDiscountCents ?? 0);

  if (input.vatStatus === "VAT") {
    if (input.applyScPwd) {
      const vatExemptCents = Math.round(input.subtotalCents / 1.12);
      const vatRemovedCents = Math.max(0, input.subtotalCents - vatExemptCents);
      const scPwdDiscountCents = Math.round(vatExemptCents * 0.20);
      const discountTotalCents = baseDiscountCents + scPwdDiscountCents;
      const totalCents = vatExemptCents - scPwdDiscountCents - baseDiscountCents;
      return {
        vatExemptCents,
        vatAmountCents: 0,
        vatRemovedCents,
        scPwdDiscountCents,
        baseDiscountCents,
        discountTotalCents,
        totalCents,
      };
    }

    const netTaxableCents = Math.max(0, input.subtotalCents - baseDiscountCents);
    const vatAmountCents = Math.round(netTaxableCents - netTaxableCents / 1.12);
    return {
      vatExemptCents: 0,
      vatAmountCents,
      vatRemovedCents: 0,
      scPwdDiscountCents: 0,
      baseDiscountCents,
      discountTotalCents: baseDiscountCents,
      totalCents: input.subtotalCents - baseDiscountCents,
    };
  }

  const scPwdDiscountCents = input.applyScPwd ? Math.round(input.subtotalCents * 0.20) : 0;
  const discountTotalCents = baseDiscountCents + scPwdDiscountCents;
  const totalCents = input.subtotalCents - scPwdDiscountCents - baseDiscountCents;
  return {
    vatExemptCents: 0,
    vatAmountCents: 0,
    vatRemovedCents: 0,
    scPwdDiscountCents,
    baseDiscountCents,
    discountTotalCents,
    totalCents,
  };
}

/**
 * Resolves the VAT status that applied when a transaction was recorded so
 * historical receipts/e-journals do not shift retroactively if the store toggles VAT mode later.
 */
export function resolveTransactionVatStatus(
  tx: {
    vat_status?: string | null;
    vat_amount_cents?: number | null;
    vat_exempt_cents?: number | null;
    sc_pwd_id?: string | null;
    total_cents?: number | null;
  },
  fallbackStoreVatStatus: string
): BirVatStatus {
  if (tx.vat_status === "VAT" || tx.vat_status === "NON-VAT") {
    return tx.vat_status;
  }
  if ((tx.vat_amount_cents ?? 0) > 0 || (tx.vat_exempt_cents ?? 0) > 0) {
    return "VAT";
  }
  if (tx.sc_pwd_id) {
    return "NON-VAT";
  }
  if ((tx.vat_amount_cents ?? 0) === 0 && (tx.total_cents ?? 0) >= 6) {
    return "NON-VAT";
  }
  return fallbackStoreVatStatus === "VAT" ? "VAT" : "NON-VAT";
}

/**
 * Reconstructs SC/PWD vs base discount breakdown from a persisted transaction row.
 * Uses persisted vat_exempt_cents (> 0 iff VAT-mode SC/PWD) so historical transactions
 * render accurately even if store VAT status is toggled later.
 */
export function deriveStoredScPwdBreakdown(input: StoredScPwdInput): StoredScPwdBreakdown {
  if (!input.scPwdId) {
    return {
      vatExemptCents: undefined,
      vatRemovedCents: 0,
      scPwdDiscountCents: 0,
      baseDiscountCents: input.discountTotalCents,
    };
  }

  const hasVatExemption = input.vatExemptCents > 0;
  const scPwdDiscountCents = hasVatExemption
    ? Math.round(input.vatExemptCents * 0.20)
    : Math.round(input.subtotalCents * 0.20);
  const vatRemovedCents = hasVatExemption
    ? Math.max(0, input.subtotalCents - input.vatExemptCents)
    : 0;
  const baseDiscountCents = Math.max(0, input.discountTotalCents - scPwdDiscountCents);

  return {
    vatExemptCents: hasVatExemption ? input.vatExemptCents : undefined,
    vatRemovedCents,
    scPwdDiscountCents,
    baseDiscountCents,
  };
}
