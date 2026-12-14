import { ReceiptData, PaperSpec } from "./receiptTypes";

export function pad(str: string, len: number, alignRight = false): string {
  const s = String(str ?? "");
  if (s.length >= len) return s.slice(0, len);
  const spaces = " ".repeat(len - s.length);
  return alignRight ? spaces + s : s + spaces;
}

export function twoCol(label: string, value: string, w: number): string[] {
  const l = String(label ?? "");
  const v = String(value ?? "");
  if (l.length + 1 + v.length <= w) {
    return [l + " ".repeat(w - l.length - v.length) + v];
  }
  if (v.length <= w - 4) {
    const trimmedLabel = l.slice(0, Math.max(1, w - v.length - 1));
    return [trimmedLabel + " ".repeat(w - trimmedLabel.length - v.length) + v];
  }
  return [l.slice(0, w), pad(v, w, true)];
}

export function center(str: string, w: number): string {
  const s = String(str ?? "");
  if (s.length >= w) return s;
  const total = w - s.length;
  const left = Math.floor(total / 2);
  return " ".repeat(left) + s + " ".repeat(total - left);
}

export function wrapAndCenter(text: string, w: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let currentLine = "";
  for (const word of words) {
    if ((currentLine + " " + word).trim().length <= w) {
      currentLine = (currentLine + " " + word).trim();
    } else {
      if (currentLine) lines.push(center(currentLine, w));
      currentLine = word;
    }
  }
  if (currentLine) lines.push(center(currentLine, w));
  return lines;
}

export function divider(char = "-", w: number): string {
  return char.repeat(w);
}

export function money(cents: number): string {
  const rounded = Math.round(Number.isFinite(cents) ? cents : 0);
  const sign = rounded < 0 ? "-" : "";
  const abs = Math.abs(rounded);
  const pesos = Math.floor(abs / 100);
  const centsPart = String(abs % 100).padStart(2, "0");
  try {
    return `${sign}₱${pesos.toLocaleString("en-US")}.${centsPart}`;
  } catch {
    const pesosStr = String(pesos).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return `${sign}₱${pesosStr}.${centsPart}`;
  }
}

export function qtyLabel(qty: number, unit: string): string {
  if (!Number.isFinite(qty)) return `0${unit}`;
  if (unit === "kg") return `${qty.toFixed(3)}kg`;
  if (["m", "ft", "L"].includes(unit)) {
    return `${qty % 1 === 0 ? qty : qty.toFixed(2)}${unit}`;
  }
  return `${qty}${unit}`;
}

export function formatDatetime(d: Date): string {
  try {
    return d.toLocaleString("en-PH", {
      month: "short", day: "numeric", year: "numeric",
      hour: "numeric", minute: "2-digit", hour12: true,
    });
  } catch {
    const pad2 = (n: number) => String(n).padStart(2, "0");
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const h = d.getHours();
    const ampm = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} ${h12}:${pad2(d.getMinutes())} ${ampm}`;
  }
}

export function buildRows(data: ReceiptData, spec: PaperSpec): string[] {
  const W = spec.charW;
  const rows: string[] = [];

  rows.push(center(data.businessName.toUpperCase(), W));
  if (data.businessAddress && data.businessAddress.trim().length > 0) {
    rows.push(...wrapAndCenter(data.businessAddress.trim(), W));
  }
  if (data.businessPhone && data.businessPhone.trim().length > 0) {
    rows.push(center(`Tel: ${data.businessPhone.trim()}`, W));
  }
  const isOfficialBir = Boolean(data.birModeEnabled && data.birPtuNo);

  if (isOfficialBir && data.birTin && data.birTin.trim().length > 0) {
    const vatLabel = data.birVatStatus === "VAT" ? "VAT REG" : "NON-VAT REG";
    rows.push(center(`TIN: ${data.birTin.trim()} ${vatLabel}`, W));
  }
  if (isOfficialBir && data.birMin && data.birMin.trim().length > 0) {
    rows.push(center(`MIN: ${data.birMin.trim()}`, W));
  }
  rows.push(center(isOfficialBir ? "SALES INVOICE" : "TRANSACTION SLIP", W));
  if (data.reprint) {
    rows.push(center("*** REPRINT COPY ***", W));
  }
  rows.push(divider("=", W));
  rows.push(`No : ${data.receiptNo}`);
  rows.push(`Date: ${formatDatetime(data.datetime)}`);
  rows.push(divider("-", W));

  const baseQtyW = W <= 36 ? Math.floor(W * 0.25) : Math.floor(W * 0.2);
  const baseAmtW = W - Math.floor(W * 0.5) - baseQtyW;
  const baseNameW = W - baseQtyW - baseAmtW;

  rows.push(pad("ITEM", baseNameW) + pad("QTY", baseQtyW, true) + pad("AMT", baseAmtW, true));
  rows.push(divider("-", W));

  for (const line of data.lines) {
    const lineCents = Math.round(line.qty * line.unitPriceCents);
    const qtyStr = qtyLabel(line.qty, line.unit);
    const amtStr = money(lineCents);
    const rowQtyW = Math.max(baseQtyW, qtyStr.length + 1);
    const rowAmtW = Math.max(baseAmtW, amtStr.length + 1);
    const rowNameW = W - rowQtyW - rowAmtW;

    if (rowNameW >= 6) {
      const nameStr = line.name.length > rowNameW
        ? line.name.slice(0, rowNameW - 1) + "…"
        : line.name;
      rows.push(
        pad(nameStr, rowNameW) +
        " ".repeat(rowQtyW - qtyStr.length) + qtyStr +
        " ".repeat(rowAmtW - amtStr.length) + amtStr
      );
    } else {
      rows.push(line.name.slice(0, W));
      rows.push(...twoCol(`  ${qtyStr}`, amtStr, W));
    }
    rows.push(`  @${money(line.unitPriceCents)}/${line.unit}`);
  }

  rows.push(divider("-", W));

  const netCents = data.totalCents ?? data.subtotalCents;
  const scPwdDiscountCents = data.scPwdDiscountCents ?? 0;
  const vatRemovedCents = scPwdDiscountCents > 0 && (data.vatExemptCents ?? 0) > 0
    ? Math.max(0, data.subtotalCents - data.vatExemptCents!)
    : 0;
  const baseDiscountCents = data.baseDiscountCents ?? 0;

  rows.push(...twoCol("SUBTOTAL", money(data.subtotalCents), W));

  if (vatRemovedCents > 0) {
    rows.push(...twoCol("Less: VAT (12%)", "-" + money(vatRemovedCents), W));
  }
  if (baseDiscountCents > 0) {
    rows.push(...twoCol("Less: Discount", "-" + money(baseDiscountCents), W));
  }
  if (scPwdDiscountCents > 0) {
    rows.push(...twoCol("SC/PWD Discount (20%)", "-" + money(scPwdDiscountCents), W));
    if (data.scPwdName) {
      rows.push(`  Name: ${data.scPwdName}`);
    }
    if (data.scPwdId) {
      rows.push(`  ID  : ${data.scPwdId}`);
    }
  }

  if (scPwdDiscountCents > 0 || vatRemovedCents > 0 || baseDiscountCents > 0) {
    rows.push(divider("-", W));
  }
  rows.push(...twoCol("TOTAL DUE", money(netCents), W));

  if (isOfficialBir && data.birTin && data.birTin.trim().length > 0) {
    rows.push(divider("-", W));
    if (data.birVatStatus === "VAT") {
      const exemptCents = data.vatExemptCents ?? 0;
      if (scPwdDiscountCents > 0) {
        rows.push(...twoCol("VATable Sales", money(0), W));
        rows.push(...twoCol("VAT Amount (12%)", money(0), W));
        rows.push(...twoCol("VAT-Exempt Sales", money(exemptCents), W));
        rows.push(...twoCol("Zero-Rated Sales", money(0), W));
      } else {
        const taxableGrossCents = Math.max(0, netCents - exemptCents);
        const vatAmountCents = data.vatAmountCents != null
          ? data.vatAmountCents
          : Math.round(taxableGrossCents - taxableGrossCents / 1.12);
        const vatableSalesCents = Math.max(0, taxableGrossCents - vatAmountCents);

        rows.push(...twoCol("VATable Sales", money(vatableSalesCents), W));
        rows.push(...twoCol("VAT Amount (12%)", money(vatAmountCents), W));
        rows.push(...twoCol("VAT-Exempt Sales", money(exemptCents), W));
        rows.push(...twoCol("Zero-Rated Sales", money(0), W));
      }
    } else {
      rows.push(...twoCol("NON-VAT Sales", money(netCents), W));
    }
  }

  rows.push(divider("-", W));

  if (data.paymentType === "CASH") {
    rows.push(...twoCol("Cash Received", money(data.cashReceivedCents ?? 0), W));
    rows.push(...twoCol("Change", money(data.changeCents ?? 0), W));
  } else if (data.paymentType === "CASHLESS") {
    rows.push(...twoCol("Cashless", money(netCents), W));
    if (data.cashlessRef) rows.push(`  Ref: ${data.cashlessRef}`);
  } else if (data.paymentType === "UTANG") {
    rows.push(...twoCol("Utang / Credit", money(netCents), W));
    if (data.customerName) rows.push(`  Customer: ${data.customerName}`);
  }

  rows.push(divider("=", W));
  if (data.receiptFooter && data.receiptFooter.trim().length > 0) {
    rows.push(...wrapAndCenter(data.receiptFooter.trim(), W));
  } else {
    rows.push(center("Thank you for your purchase!", W));
    rows.push(center("Please come again :)", W));
  }

  if (!isOfficialBir) {
    rows.push(divider("-", W));
    rows.push(...wrapAndCenter("THIS DOCUMENT IS NOT AN OFFICIAL SALES INVOICE", W));
    rows.push(...wrapAndCenter("NOT VALID FOR CLAIM OF INPUT TAX", W));
    rows.push(...wrapAndCenter("FOR STORE RECORD / REFERENCE ONLY", W));
  } else {
    rows.push(divider("-", W));
    if (data.scPwdId && data.scPwdName) {
      rows.push(center("SC/PWD Details:", W));
      rows.push(center(`Name: ${data.scPwdName}`, W));
      rows.push(center(`ID No: ${data.scPwdId}`, W));
      rows.push(divider("-", W));
    }
    if (data.birPtuNo) {
      rows.push(center(`PTU No: ${data.birPtuNo}`, W));
    }
    if (data.birSerialNo) {
      rows.push(center(`Device SN: ${data.birSerialNo}`, W));
    }
    if (data.birAccNo) {
      rows.push(center(`Accreditation No:`, W));
      rows.push(center(data.birAccNo, W));
    }
    if (data.birTin && data.birVatStatus === "NON-VAT") {
      rows.push(divider("-", W));
      rows.push(...wrapAndCenter("THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX.", W));
    }
  }
  rows.push("");

  return rows;
}
