import { localKey } from "./dates";
import type { Data, Language, Request } from "./types";

function formatLocalDate(raw: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? localKey(parsed) : raw.split("T")[0];
}

export function peso(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new Error("Invalid cents");
  const n = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}₱${Math.floor(n / 100).toLocaleString("en-US")}.${String(n % 100).padStart(2, "0")}`;
}

const messages: Record<string, Record<Language, string>> = {
  readonly: { en: "Read-only assistant. No records or files were changed. Use the POS screen for authorized changes.", tl: "Pambasa lang ang assistant. Walang rekord o file na binago. Gamitin ang POS screen para sa awtorisadong pagbabago.", ceb: "Pangbasa lang ang assistant. Walay rekord o file nga giusab. Gamita ang POS screen para sa gitugot nga pag-usab." },
  unsupported: { en: "Unsupported request. Ask about sales, stock, customer utang, expenses, kompra, top sellers or store overview.", tl: "Hindi suportado ang tanong. Magtanong tungkol sa sales, stock, utang, gastos, kompra, mabentang produkto o buod ng tindahan.", ceb: "Dili suportado ang pangutana. Pangutana bahin sa sales, stock, utang, gasto, kompra, kusog mahalin o kahimtang sa tindahan." },
  date: { en: "Which reporting period? Use today, yesterday, this/last week, this/last month, or YYYY-MM-DD to YYYY-MM-DD. One shared period per question; no future dates.", tl: "Anong panahon ng ulat? Gamitin ang ngayon, kahapon, ngayong/nakaraang linggo o buwan, o YYYY-MM-DD to YYYY-MM-DD. Isang panahon bawat tanong; walang petsa sa hinaharap.", ceb: "Unsang panahon sa taho? Gamita ang karon, gahapon, karong/miaging semana o bulan, o YYYY-MM-DD to YYYY-MM-DD. Usa ka panahon matag pangutana; walay umaabot nga petsa." },
  sales_or_profit: { en: "Does that mean completed sales or profit? Reply sales or profit. They are not the same.", tl: "Completed sales ba o tubo ang ibig mong sabihin? Sagot: sales o profit. Magkaiba ang mga ito.", ceb: "Completed sales ba o ginansya ang pasabot? Tubag: sales o profit. Dili sila pareho." },
  scope: { en: "Please specify one supported metric, or join metrics with 'and' for a shared period. Profit, actual cash flow and drawer balance cannot be inferred from sales alone.", tl: "Linawin ang sukatan, o pagdugtungin gamit ang 'at' para sa iisang panahon. Hindi makukuha ang tunay na tubo, cash flow o laman ng kaha mula sa sales lang.", ceb: "Klaroha ang sukdanan, o gamita ang 'ug' para sa usa ka panahon. Dili makuha ang tinuod nga ginansya, cash flow o sulod sa kaha gikan sa sales lang." },
  context: { en: "Which topic? Previous context is missing or expired. Please include the metric and period.", tl: "Anong paksa? Wala na o paso na ang naunang konteksto. Isama ang sukatan at panahon.", ceb: "Unsang hilisgutan? Wala na o napaso na ang unang konteksto. Iapil ang sukdanan ug panahon." },
  current: { en: "Only current stock and current outstanding utang are available here, not historical snapshots. Ask without a past period, or request sales for that period.", tl: "Kasalukuyang stock at natitirang utang lang ang available dito, hindi dating snapshot. Alisin ang lumang panahon o humingi ng sales sa panahong iyon.", ceb: "Karon nga stock ug nahibiling utang lang ang ania, dili karaang snapshot. Tangtanga ang nangaging panahon o pangayo og sales alang niini." },
  entity: { en: "Which exact record? Reply with a full name or one displayed #ID. Spelling suggestions need confirmation.", tl: "Aling eksaktong rekord? Isagot ang buong pangalan o ipinakitang #ID. Kailangang kumpirmahin ang mungkahing baybay.", ceb: "Unsang eksaktong rekord? Itubag ang tibuok ngalan o gipakitang #ID. Kinahanglang kumpirmahon ang gisugyot nga spelling." },
  missing: { en: "No matching active product or customer found. Check the full name/barcode. No store-wide total substituted.", tl: "Walang katugmang aktibong produkto o customer. Suriin ang buong pangalan/barcode. Hindi ipinalit ang kabuuan ng tindahan.", ceb: "Walay katugmang aktibong produkto o customer. Susiha ang tibuok ngalan/barcode. Wala gipuli ang kinatibuk-an sa tindahan." },
  error: { en: "Could not read store data. No figures returned; retry when the database is available.", tl: "Hindi mabasa ang datos ng tindahan. Walang halagang ibinigay; subukan kapag available na ang database.", ceb: "Dili mabasa ang datos sa tindahan. Walay kantidad nga gihatag; sulayi kon andam na ang database." },
  profit: { en: "True profit/net income is unavailable: sales items have no historical COGS (cost of goods sold). Current product cost and inventory purchases are not historical COGS. Sales, inventory purchases and recorded operating expenses can be reported separately; their difference is not verified profit or actual cash flow.", tl: "Hindi makukuwenta ang tunay na tubo/net income: walang historical COGS (halaga ng panindang naibenta) sa sale items. Hindi historical COGS ang kasalukuyang cost o kompra. Maaaring hiwalay na iulat ang sales, kompra at gastos; hindi beripikadong tubo o aktuwal na cash flow ang diperensya nila.", ceb: "Dili makwenta ang tinuod nga ginansya/net income: walay historical COGS (gasto sa panindang nahalin) sa sale items. Dili historical COGS ang kasamtangang cost o kompra. Mahimong ilahi ang sales, kompra ug gasto; dili napamatud-ang ginansya o aktuwal nga cash flow ang ilang diperensya." },
  subday_unsupported: {
    en: "Inventory purchases and operating expenses are recorded with calendar dates only (YYYY-MM-DD), not sub-day timestamps. Full-day totals cannot be substituted for morning or afternoon queries.",
    tl: "Nakatala lamang ang kompra at operating expenses na may petsa ng kalendaryo (YYYY-MM-DD), walang oras ng araw. Hindi maaaring ipalit ang buong araw sa tanong sa umaga o hapon.",
    ceb: "Narekord ang kompra ug operating expenses nga may petsa sa kalendaryo lamang (YYYY-MM-DD), walay oras sa adlaw. Dili mahimong ipuli ang tibuok adlaw sa pangutana bahin sa buntag o hapon."
  },
};

export function message(reason: string, language: Language): string {
  return (messages[reason] ?? messages.unsupported)[language];
}

const labels: Record<Language, Record<string, string>> = {
  en: {
    period: "Period", sales: "Completed sales", expenses: "Recorded operating expenses", purchases: "Inventory purchases (kompra)", debt: "Current outstanding utang", inventory: "Current active products", low: "Current low/out-of-stock products", top: "Top sellers by remaining sold quantity (refund-adjusted; units differ)", current: "Current, not historical", shown: "Shown", count: "receipts", noProfit: "Sales are not profit. UTANG sales are not cash received; repayments are not new sales.", collections: "Recorded collections", caveat: "Stored records only; not actual cash flow or drawer balance. Refund/void history may have rewritten earlier totals or repayments.", cashSales: "CASH sales", cashlessSales: "CASHLESS sales", cashRepay: "CASH utang repayments", cashlessRepay: "CASHLESS utang repayments", none: "None", untracked: "untracked (not stock-tracked)",
    emptyStore: "No recorded transactions or expenses for this period.",
    periodAllTime: "All time (since opening)",
    oldestDebtTitle: "Oldest recorded outstanding credit receipt:",
    receiptDate: "Receipt date",
    customer: "Customer",
    unpaidReceipt: "Unpaid on receipt",
    customerTotalBalance: "Customer current total balance",
    lastPayment: "Last payment recorded",
    oldestDebtNote: "(Based on individual receipt tracking. Payments allocated FIFO.)",
    noOldestDebt: "No recorded outstanding credit transactions found.",
    creditTxTitle: "Recorded credit purchases",
    noBorrowers: "No credit purchases recorded for this period.",
    creditTxNote: "New credit purchases in this period; not total debt balance.",
    showingRange: "Showing",
    nextPagePrompt: 'Say "next" or "sunod" to see next page.',
    endOfListPrompt: '(End of debt list. Say "previous" or "unang pahina" to go back.)',
    comparisonTitle: "Sales comparison",
    diffLabel: "Difference",
    pctLabel: "Change",
    higherLabel: "Higher sales in",
    equalLabel: "Equal sales in both periods",
    noRecordedSales: "No recorded sales",
    noPctBaseZero: "Cannot calculate percentage: base period has no recorded sales (₱0.00)",
    bestDayTitle: "Highest recorded sales day",
    noBestDay: "No recorded sales in this period.",
    avgSalesTitle: "Average daily sales",
    perCalendarDay: "per calendar day",
    perActiveDay: "per active trading day",
    calendarDays: "calendar days",
    activeDays: "days with sales",
    activeTrading: "Active trading days",
    expenseBreakdownTitle: "Operating expenses breakdown",
    suppliersTitle: "Inventory suppliers",
    restockTitle: "Fast-selling low-stock products to restock",
    staleDebtTitle: "Customers with no recent repayments",
  },
  tl: {
    period: "Panahon", sales: "Completed sales (natapos na benta)", expenses: "Naitalang gastos sa operasyon", purchases: "Biniling paninda (kompra)", debt: "Kasalukuyang natitirang utang", inventory: "Aktibong produkto ngayon", low: "Mga produktong paubos/ubos ngayon", top: "Pinakamabenta ayon sa natitirang dami matapos ang refund (magkakaiba ang unit)", current: "Kasalukuyan, hindi dating snapshot", shown: "Ipinakita", count: "resibo", noProfit: "Hindi tubo ang sales. Hindi natanggap na cash ang UTANG sales; hindi bagong sales ang bayad sa utang.", collections: "Naitalang koleksyon", caveat: "Naitalang datos lang; hindi aktuwal na cash flow o laman ng kaha. Maaaring nabago ng refund/void ang dating totals o bayad sa utang.", cashSales: "CASH sales", cashlessSales: "CASHLESS sales", cashRepay: "CASH na bayad sa utang", cashlessRepay: "CASHLESS na bayad sa utang", none: "Wala", untracked: "hindi sinusubaybayan ang stock",
    emptyStore: "Walang narekord na transaksyon o gastos sa panahong ito.",
    periodAllTime: "Sa lahat ng panahon (mula simula)",
    oldestDebtTitle: "Kinaunahang narekord na natitirang utang sa resibo:",
    receiptDate: "Petsa ng resibo",
    customer: "Customer",
    unpaidReceipt: "Hindi pa bayad sa resibo",
    customerTotalBalance: "Kasalukuyang kabuuang utang ng customer",
    lastPayment: "Huling naitalang bayad",
    oldestDebtNote: "(Ayon sa talaan ng bawat resibo. FIFO ang pagbayad.)",
    noOldestDebt: "Walang narekord na natitirang utang sa transaksyon.",
    creditTxTitle: "Naitalang nag-utang sa paninda",
    noBorrowers: "Walang narekord na nag-utang sa panahong ito.",
    creditTxNote: "Bagong utang sa panahong ito; hindi kabuuang balanse ng utang.",
    showingRange: "Ipinapakita",
    nextPagePrompt: 'Sabihin ang "sunod" o "next" para makita ang susunod na pahina.',
    endOfListPrompt: '(Dulo ng listahan ng utang. Sabihin ang "nakaraan" para bumalik.)',
    comparisonTitle: "Paghahambing ng benta",
    diffLabel: "Diperensya",
    pctLabel: "Pagbabago",
    higherLabel: "Mas malaking benta noong",
    equalLabel: "Pareho ang benta sa dalawang panahon",
    noRecordedSales: "Walang narekord na benta",
    noPctBaseZero: "Hindi makwenta ang porsyento: walang narekord na benta sa naunang panahon (₱0.00)",
    bestDayTitle: "Araw na may pinakamalaking benta",
    noBestDay: "Walang narekord na benta sa panahong ito.",
    avgSalesTitle: "Karaniwang benta bawat araw",
    perCalendarDay: "bawat araw sa kalendaryo",
    perActiveDay: "bawat araw na may benta",
    calendarDays: "mga araw sa kalendaryo",
    activeDays: "mga araw na may benta",
    activeTrading: "Mga aktibong araw ng benta",
    expenseBreakdownTitle: "Breakdown ng gastos sa operasyon",
    suppliersTitle: "Mga supplier ng paninda",
    restockTitle: "Mga mabentang produktong paubos na dapat ikompra",
    staleDebtTitle: "Mga customer na matagal nang hindi nagbabayad",
  },
  ceb: {
    period: "Panahon", sales: "Completed sales (nahuman nga sales)", expenses: "Narekord nga gasto sa operasyon", purchases: "Gipalit nga paninda (kompra)", debt: "Karon nga nahibiling utang", inventory: "Aktibong produkto karon", low: "Mga produktong hapit mahurot/nahurot karon", top: "Pinakahalin sumala sa nahibiling gidaghanon human sa refund (lainlain ang unit)", current: "Karon, dili karaang snapshot", shown: "Gipakita", count: "resibo", noProfit: "Dili ginansya ang sales. Dili nadawat nga cash ang UTANG sales; dili bag-ong sales ang bayad sa utang.", collections: "Narekord nga koleksyon", caveat: "Narekord nga datos lang; dili aktuwal nga cash flow o sulod sa kaha. Mahimong nabag-o sa refund/void ang karaang totals o bayad sa utang.", cashSales: "CASH sales", cashlessSales: "CASHLESS sales", cashRepay: "CASH nga bayad sa utang", cashlessRepay: "CASHLESS nga bayad sa utang", none: "Wala", untracked: "wala gisubay ang stock",
    emptyStore: "Walay narekord nga transaksyon o gasto niining panahona.",
    periodAllTime: "Sa tanang panahon (sukad nagsugod)",
    oldestDebtTitle: "Pinakadugay nga narekord nga wala pa nabayran nga utang sa resibo:",
    receiptDate: "Petsa sa resibo",
    customer: "Customer",
    unpaidReceipt: "Wala pa mabayri sa resibo",
    customerTotalBalance: "Karon nga kinatibuk-ang utang sa customer",
    lastPayment: "Kataposang narekord nga bayad",
    oldestDebtNote: "(Subay sa talaan sa matag resibo. FIFO ang pagbayad.)",
    noOldestDebt: "Walay narekord nga nabilin nga utang sa transaksyon.",
    creditTxTitle: "Narekord nga nangutang sa paninda",
    noBorrowers: "Walay narekord nga nangutang niining panahona.",
    creditTxNote: "Bag-ong utang niining panahona; dili kinatibuk-ang nahibiling utang.",
    showingRange: "Gipakita",
    nextPagePrompt: 'Isulti ang "sunod" o "next" aron makita ang sunod nga pahina.',
    endOfListPrompt: '(Katapusan sa listahan sa utang. Isulti ang "miagi" aron mobalik.)',
    comparisonTitle: "Pagtandi sa halin",
    diffLabel: "Diperensya",
    pctLabel: "Kausaban",
    higherLabel: "Mas dako nga halin sa",
    equalLabel: "Pareho ang halin sa duha ka panahon",
    noRecordedSales: "Walay narekord nga halin",
    noPctBaseZero: "Dili makwenta ang porsyento: walay narekord nga halin sa unang panahon (₱0.00)",
    bestDayTitle: "Adlaw nga may pinakadako nga halin",
    noBestDay: "Walay narekord nga halin niining panahona.",
    avgSalesTitle: "Kasagaran nga halin matag adlaw",
    perCalendarDay: "kada adlaw sa kalendaryo",
    perActiveDay: "kada adlaw nga naay halin",
    calendarDays: "mga adlaw sa kalendaryo",
    activeDays: "mga adlaw nga naay halin",
    activeTrading: "Mga adlaw nga naay transaksyon sa benta",
    expenseBreakdownTitle: "Breakdown sa gasto sa operasyon",
    suppliersTitle: "Mga supplier sa paninda",
    restockTitle: "Mga kusog mahalin nga paubos na nga angay unahon og kompra",
    staleDebtTitle: "Mga customer nga dugay na wala kabayad",
  },
};

export function formatResponse(data: Data, request: Request): string {
  const l = labels[request.language];
  const periodText = request.allTime
    ? l.periodAllTime
    : `${request.range.from}${request.range.to === request.range.from ? "" : ` – ${request.range.to}`}`;
  const lines = [`${l.period}: ${periodText}`];
  const isOverview = request.intents.includes("overview");
  const noActivity = isOverview &&
    (!data.sales || data.sales.count === 0) &&
    (!data.expenses || data.expenses.total_cents === 0) &&
    (!data.purchases || data.purchases.total_cents === 0);
  if (noActivity) {
    lines.push(l.emptyStore);
  }
  if (data.sales) {
    const s = data.sales;
    lines.push(`${l.sales}${request.payment ? ` [${request.payment}]` : ""}: ${peso(s.total_cents)} (${s.count} ${l.count})`, `CASH ${peso(s.cash_cents)} · CASHLESS ${peso(s.cashless_cents)} · UTANG ${peso(s.credit_cents)}`, l.noProfit);
  }
  if (data.comparison) {
    const c = data.comparison;
    const firstText = `${c.first.range.from}${c.first.range.to === c.first.range.from ? "" : ` – ${c.first.range.to}`}`;
    const secondText = `${c.second.range.from}${c.second.range.to === c.second.range.from ? "" : ` – ${c.second.range.to}`}`;
    const diff = c.difference_cents;
    const diffSign = diff >= 0 ? "+" : "-";
    const absDiff = Math.abs(diff);

    if (c.mode === "which_higher") {
      if (c.first.total_cents > c.second.total_cents) {
        lines.push(`${l.higherLabel} ${firstText} (${peso(c.first.total_cents)}, ${c.first.count} ${l.count}) kaysa ${secondText} (${peso(c.second.total_cents)}, ${c.second.count} ${l.count}). ${l.diffLabel}: +${peso(diff)}${c.percent !== null ? ` (+${c.percent}%)` : ""}.`);
      } else if (c.second.total_cents > c.first.total_cents) {
        lines.push(`${l.higherLabel} ${secondText} (${peso(c.second.total_cents)}, ${c.second.count} ${l.count}) kaysa ${firstText} (${peso(c.first.total_cents)}, ${c.first.count} ${l.count}). ${l.diffLabel}: -${peso(absDiff)}${c.percent !== null ? ` (${c.percent}%)` : ""}.`);
      } else {
        lines.push(`${l.equalLabel}: ${peso(c.first.total_cents)}.`);
      }
    } else if (c.mode === "diff") {
      lines.push(`${l.diffLabel}: ${diffSign}${peso(absDiff)} (${firstText}: ${peso(c.first.total_cents)} vs ${secondText}: ${peso(c.second.total_cents)}).`);
    } else if (c.mode === "percent") {
      if (c.percent !== null) {
        const pctSign = c.percent >= 0 ? "+" : "";
        const dir = request.language === "ceb" ? (c.percent >= 0 ? "pagsaka" : "pag-us-os") : request.language === "tl" ? (c.percent >= 0 ? "pagtaas" : "pagbaba") : (c.percent >= 0 ? "increase" : "decrease");
        lines.push(`${pctSign}${c.percent}% ${dir} (${secondText}: ${peso(c.second.total_cents)} → ${firstText}: ${peso(c.first.total_cents)}).`);
      } else {
        lines.push(`${l.noPctBaseZero}. ${l.diffLabel}: ${diffSign}${peso(absDiff)}.`);
      }
    } else {
      lines.push(`${l.comparisonTitle}: ${firstText} vs ${secondText}`);
      lines.push(`• ${firstText}: ${c.first.count === 0 ? l.noRecordedSales : `${peso(c.first.total_cents)} (${c.first.count} ${l.count})`}`);
      lines.push(`• ${secondText}: ${c.second.count === 0 ? l.noRecordedSales : `${peso(c.second.total_cents)} (${c.second.count} ${l.count})`}`);
      lines.push(`${l.diffLabel}: ${diffSign}${peso(absDiff)}${c.percent !== null ? ` (${c.percent >= 0 ? "+" : ""}${c.percent}%)` : ` (${l.noPctBaseZero})`}`);
      const higher = c.first.total_cents > c.second.total_cents ? `${firstText} (+${peso(diff)})` : c.second.total_cents > c.first.total_cents ? `${secondText} (+${peso(absDiff)})` : l.equalLabel;
      lines.push(`${l.higherLabel}: ${higher}`);
      lines.push(l.noProfit);
    }
  }
  if (data.best_day !== undefined) {
    if (data.best_day) {
      lines.push(`${l.bestDayTitle}: ${data.best_day.day}`);
      lines.push(`• ${l.sales}: ${peso(data.best_day.total_cents)} (${data.best_day.count} ${l.count})`);
      lines.push(l.noProfit);
    } else {
      lines.push(l.noBestDay);
    }
  }
  if (data.average_sales) {
    const a = data.average_sales;
    lines.push(`${l.avgSalesTitle}: ${peso(a.per_calendar_day_cents)} ${l.perCalendarDay}`);
    lines.push(`• ${l.sales}: ${peso(a.total_cents)} (${a.count} ${l.count}) · ${a.calendar_days} ${l.calendarDays}`);
    if (a.per_active_day_cents !== null) {
      lines.push(`• ${l.activeTrading}: ${peso(a.per_active_day_cents)} ${l.perActiveDay} (${a.active_days} ${l.activeDays})`);
    }
    lines.push(l.noProfit);
  }
  if (data.expense_breakdown) {
    lines.push(`${l.expenseBreakdownTitle}: ${peso(data.expense_breakdown.total_cents)}`);
    for (const cat of data.expense_breakdown.categories) {
      lines.push(`• ${cat.category}: ${peso(cat.total_cents)} (${cat.count})`);
    }
  }
  if (data.suppliers) {
    lines.push(`${l.suppliersTitle}: ${peso(data.suppliers.total_cents)} (${data.suppliers.group_count} suppliers)`);
    for (const s of data.suppliers.suppliers) {
      lines.push(`• ${s.supplier ?? "Direct"}: ${peso(s.total_cents)} (${s.count} ${l.count}, last: ${s.last_date})`);
    }
  }
  if (data.restock) {
    lines.push(`${l.restockTitle}:`);
    if (data.restock.products.length === 0) {
      lines.push(l.none);
    } else {
      for (const p of data.restock.products) {
        lines.push(`• ${p.name}: stock ${p.current_stock} ${p.unit} (reorder: ${p.reorder_level}), recorded sales: ${p.sold_qty}`);
      }
    }
  }
  if (data.stale_debt) {
    lines.push(`${l.staleDebtTitle}: ${peso(data.stale_debt.total_cents)} (${data.stale_debt.count} customers)`);
    if (data.stale_debt.totalPages && data.stale_debt.totalPages > 1) {
      const start = ((data.stale_debt.page ?? 1) - 1) * (data.stale_debt.pageSize ?? 10) + 1;
      const end = Math.min((data.stale_debt.page ?? 1) * (data.stale_debt.pageSize ?? 10), data.stale_debt.count);
      lines.push(`${l.showingRange} ${start}–${end} of ${data.stale_debt.count} (Page ${data.stale_debt.page} of ${data.stale_debt.totalPages})`);
    }
    for (const c of data.stale_debt.customers) {
      lines.push(`• ${c.name}: ${peso(c.balance_cents)} · last payment: ${c.last_payment_date ? formatLocalDate(c.last_payment_date) : l.none}`);
    }
    if (data.stale_debt.totalPages && data.stale_debt.totalPages > 1) {
      if ((data.stale_debt.page ?? 1) < data.stale_debt.totalPages) lines.push(l.nextPagePrompt);
      else lines.push(l.endOfListPrompt);
    }
  }
  if (data.expenses) lines.push(`${l.expenses}: ${peso(data.expenses.total_cents)}`);
  if (data.purchases) lines.push(`${l.purchases}: ${peso(data.purchases.total_cents)}`);
  if (data.collections) {
    const c = data.collections;
    lines.push(`${l.collections}:`, `• ${l.cashSales}: ${peso(c.cash_sales_cents)}`, `• ${l.cashRepay}: ${peso(c.cash_repayments_cents)}`, `• ${l.cashlessSales}: ${peso(c.cashless_sales_cents)}`, `• ${l.cashlessRepay}: ${peso(c.cashless_repayments_cents)}`);
    if (data.repayments && data.repayments.length > 0) {
      lines.push(`${l.repaymentsTitle ?? "Repayments"}:`);
      for (const r of data.repayments) {
        lines.push(`• ${r.customer_name}: ${peso(r.amount_cents)} (${r.payment_type})`);
      }
    }
    lines.push(l.caveat);
  }
  if (data.multiple_debts) {
    lines.push(`Customers with multiple outstanding receipts (${data.multiple_debts.count}):`);
    if (data.multiple_debts.customers.length === 0) {
      lines.push(l.none);
    } else {
      for (const c of data.multiple_debts.customers) {
        lines.push(`• ${c.name}: ${c.receipt_count} receipts · ${peso(c.balance_cents)}`);
      }
    }
  }
  if (data.last_payment) {
    const lp = data.last_payment;
    if (lp.last_payment_date) {
      const dateStr = formatLocalDate(lp.last_payment_date);
      const amtStr = lp.last_amount_cents ? ` (${peso(lp.last_amount_cents)})` : "";
      lines.push(`Last recorded payment for ${lp.customer_name}: ${dateStr}${amtStr}`);
    } else {
      lines.push(`No recorded payment for ${lp.customer_name}. (Absence of record is not proof customer never paid.)`);
    }
  }
  if (data.oldest_debt !== undefined) {
    if (data.oldest_debt) {
      const o = data.oldest_debt;
      lines.push(
        l.oldestDebtTitle,
        `• ${l.customer}: ${o.customer_name}`,
        `• ${l.receiptDate}: ${o.sale_date} (${o.receipt_no})`,
        `• ${l.unpaidReceipt}: ${peso(o.remaining_cents)} (${peso(o.total_cents)} original)`,
        `• ${l.customerTotalBalance}: ${peso(o.customer_total_balance_cents)}`,
        `• ${l.lastPayment}: ${o.last_payment_date ? formatLocalDate(o.last_payment_date) : l.none}`,
        l.oldestDebtNote
      );
    } else {
      lines.push(l.noOldestDebt);
    }
  }
  if (data.credit_transactions) {
    const ct = data.credit_transactions;
    lines.push(`${l.creditTxTitle}: ${peso(ct.total_cents)} (${ct.customer_count} customers, ${ct.tx_count} ${l.count})`);
    if (ct.customers.length === 0) {
      lines.push(l.noBorrowers);
    } else {
      if (ct.totalPages && ct.totalPages > 1) {
        const start = ((ct.page ?? 1) - 1) * (ct.pageSize ?? 10) + 1;
        const end = Math.min((ct.page ?? 1) * (ct.pageSize ?? 10), ct.customer_count);
        lines.push(`${l.showingRange} ${start}–${end} of ${ct.customer_count} (Page ${ct.page} of ${ct.totalPages})`);
      }
      for (const b of ct.customers) {
        lines.push(`• ${b.customer_name}: ${peso(b.total_borrowed_cents)} (${b.tx_count} ${l.count}) · Balance: ${peso(b.current_balance_cents)}`);
      }
      lines.push(l.creditTxNote);
    }
  }
  if (data.debt) {
    lines.push(`${l.debt}: ${peso(data.debt.total_cents)} (${data.debt.count}) — ${l.current}`);
    if (data.debt.totalPages && data.debt.totalPages > 1) {
      const start = ((data.debt.page ?? 1) - 1) * (data.debt.pageSize ?? 10) + 1;
      const end = Math.min((data.debt.page ?? 1) * (data.debt.pageSize ?? 10), data.debt.count);
      lines.push(`${l.showingRange} ${start}–${end} of ${data.debt.count} (Page ${data.debt.page} of ${data.debt.totalPages})`);
    }
    for (const c of data.debt.customers) lines.push(`${c.name}: ${peso(c.balance_cents)}`);
    if (data.debt.count > data.debt.customers.length && (!data.debt.totalPages || data.debt.totalPages <= 1)) {
      lines.push(`${l.shown}: ${data.debt.customers.length}/${data.debt.count}`);
    }
    if (data.debt.totalPages && data.debt.totalPages > 1) {
      if ((data.debt.page ?? 1) < data.debt.totalPages) lines.push(l.nextPagePrompt);
      else lines.push(l.endOfListPrompt);
    }
  }
  for (const [stock, label] of [[data.inventory, l.inventory], [data.low_stock, l.low]] as const) {
    if (!stock) continue;
    const unitsNote = stock.total_units !== undefined ? ` (${stock.total_units} units)` : "";
    lines.push(`${label}: ${stock.count}${unitsNote} — ${l.current}`);
    if (stock.totalPages && stock.totalPages > 1) {
      const start = ((stock.page ?? 1) - 1) * (stock.pageSize ?? 10) + 1;
      const end = Math.min((stock.page ?? 1) * (stock.pageSize ?? 10), stock.count);
      lines.push(`${l.showingRange} ${start}–${end} of ${stock.count} (Page ${stock.page} of ${stock.totalPages})`);
    }
    for (const p of stock.products) lines.push(`${p.name}: ${p.track_stock ? `${p.current_stock} ${p.unit}` : l.untracked}`);
    if (stock.untracked_count && stock.untracked_count > 0) {
      lines.push(`${stock.untracked_count} ${l.untracked}`);
    }
    if (stock.count > stock.products.length && (!stock.totalPages || stock.totalPages <= 1)) {
      lines.push(`${l.shown}: ${stock.products.length}/${stock.count}`);
    }
    if (stock.totalPages && stock.totalPages > 1) {
      if ((stock.page ?? 1) < stock.totalPages) lines.push(l.nextPagePrompt);
      else lines.push(l.endOfListPrompt);
    }
  }
  if (data.top_sellers) {
    lines.push(l.top);
    if (!data.top_sellers.length) lines.push(l.none);
    for (const p of data.top_sellers) lines.push(`${p.name}: ${p.qty} ${p.unit}`);
    if (data.top_sellers.length === 10) lines.push(`${l.shown}: top 10`);
  }
  return lines.join("\n");
}
