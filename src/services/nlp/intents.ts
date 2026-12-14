import { normalize } from "./normalize";
import { stripDates } from "./dates";
import type { Detection, Intent } from "./types";

const rules: [Intent, number, RegExp][] = [
  ["restock_insight", 9, /\b(unahon\s+(?:og\s+)?kompra|unsa(?:ng)?\s+(?:akong?\s+)?unahon\s+(?:og\s+)?kompra|what\s+(?:should\s+i|to)\s+restock(?:\s+first)?|which\s+products?\s+should\s+i\s+restock|unsa(?:y)?\s+kusog\s+mahalin\s+pero\s+hapit\s+mahurot|fast[- ]selling\s+low[- ]stock|dapat\s+bantayan\s+sa\s+inventory|restock\s+priorit\w*|(?:what\s+should\s+i\s+)?priorit(?:ize|y)\s+(?:to\s+)?restock|(?:anong?\s+)?dapat\s+unahing?\s+(?:(?:bilhin|i-?restock)(?:\s+(?:o|or|ug)\s+(?:bilhin|i-?restock))?|bilhin|i-?restock)|(?:kailangan|dapat)\s+nang\s+bilhin\s+o\s+i-?restock\s+agad|kailangan\s+i-?restock\s+agad)\b/],
  ["stale_debt", 9, /\b(dugay\s+na(?:\s+kaayo(?:ng)?)?\s+wala(?:ng)?\s+(?:naka|ka)?bayad|matagal\s+nang?\s+hindi\s+nagbabayad|no\s+recent\s+repayments?|overdue\s+customers?|haven'?t\s+paid\s+recently|(?:daghan(?:g)?|maramin?g?)\s+(?:nga\s+)?(?:wala(?:ng)?|hindi)\s+(?:naka|ka)?bayad)\b/],
  ["multiple_debts", 9, /\b(multiple\s+(?:unpaid|outstanding)\s+receipts?|daghan(?:g)?\s+(?:og\s+)?(?:unpaid\s+)?(?:utang\s+)?receipts?|maraming\s+(?:unpaid\s+)?(?:utang\s+)?receipts?)\b/],
  ["last_payment", 9, /\b(last\s+payment|huling\s+bayad|ulihing\s+(?:nga\s+)?(?:ni)?bayad|kanus-?a\s+(?:man\s+)?(?:siya\s+)?(?:last\s+|ulihing\s+)?(?:ni)?bayad|kailan\s+(?:siya\s+)?(?:huling\s+)?nagbayad|nag-abot\s+ng\s+bayad|when\s+(?:did\s+)?(?:he|she|they)?\s*(?:last\s+)?pay|pila\s+(?:ang\s+|may\s+|man\s+ang\s+)?(?:iyang\s+)?gibayad|magkano\s+(?:ang\s+)?(?:kanyang\s+|iyang\s+)?ibinayad|how\s+much\s+(?:did\s+)?(?:he|she|they)?\s*pay)\b/],
  ["expense_breakdown", 9, /\b(expense\s+breakdown|gastos\s+breakdown|breakdown\s+sa\s+(?:mga\s+)?gasto\w*|breakdown\s+ng\s+(?:mga\s+)?(?:naging\s+)?gastos|breakdown\s+ng\s+(?:mga\s+)?gastos|expenses?\s+by\s+categor\w*|gastos\s+kada\s+kategoriya|(?:pinakadako|pinakamalaki|pinakamataas|highest)\s+(?:nga\s+)?(?:gasto\w*|gastusin|expenses?)|(?:gasto\w*|gastusin|expenses?)\s+(?:ang\s+)?(?:pinakadako|pinakamalaki|pinakamataas|highest)|saan\s+napunta\s+ang\s+gastos|(?:which\s+)?expense\s+categor\w*)\b/],
  ["suppliers", 9, /\b(suppliers?|mga\s+supplier|purchase\s+suppliers?|kompra\s+supplier|list\s+of\s+suppliers?)\b/],
  ["best_day", 8, /\b((?:aling|anong)\s+araw\s+(?:ang\s+)?(?:may\s+)?(?:pinakamataas|pinakamalaki)\s+(?:na\s+)?(?:sales|benta)(?:\s+recorded)?|highest(?:[\s-]+sales)?(?:\s+recorded)?\s+day|highest\s+recorded\s+sales\s+day|best\s+(?:sales\s+)?day|peak\s+(?:sales\s+)?day|pinakadako\s+(?:nga\s+)?(?:halin\s+)?(?:nga\s+)?adlaw|pinakamalaking\s+benta\s+na\s+araw|pinakamataas\s+na\s+benta\s+na\s+araw|(?:unsa\s+nga\s+|kanus-?a\s+|kanusa\s+)?adlaw\s+(?:ang\s+|nga\s+)?pinakadako\s+(?:og\s+|atong\s+|ang\s+)?halin|araw\s+na\s+pinakamalaki\s+ang\s+benta|(?:single\s+)?highest\s+sales\s+day)\b/],
  ["average_sales", 8, /\b(average\s+(?:daily\s+)?sales|average\s+halin|average\s+benta|daily\s+average\s+sales|kasagaran\s+(?:nga\s+)?halin(?:\s+matag\s+adlaw)?|karaniwang\s+benta(?:\s+bawat\s+araw)?|average\s+sales\s+kada\s+adlaw)\b/],
  ["oldest_debt", 9, /\b((?:pinaka[- ]?)?oldest\s+(?:active\s+)?(?:unpaid\s+)?(?:credit\s+transaction|utang|debt|balance)|pinaka-?oldest|pinakadugay\s+(?:nga\s+)?(?:naay\s+)?utang|pinakadugay\s+(?:nga\s+)?wala\s+(?:pa\s+)?(?:ka)?bayad|pinakamatagal\s+na\s+utang|pinakauna\s+nga\s+utang|pinakaunang?\s+(?:utang|nangutang)(?:\s+nga\s+(?:wala|wa)\s+(?:pa\s+)?(?:ka)?bayad)?|longest\s+(?:unpaid|outstanding)\s+debt)\b/],
  ["credit_transactions", 9, /\b(kinsay?\s+nangutang|sino(?:-?sino)?(?:ng)?\s+(?:mga\s+)?(?:suki\s+)?(?:ang\s+)?nangutang|who\s+borrowed|who\s+took\s+credit|(?:today'?s\s+)?(?:list\s+)?utang\s+customers|nagpautang|nangutang)\b/],
  ["top_sellers", 8, /\b(top(?:\s+\d+)?\s+products?|top\s+sellers?|best\s+sellers?|(?:top|best)[\s-]+selling|bestsellers?|most sold|popular|pinakamabenta\w*|mabenta|pinakahalin|kusog\s+(?:ba\s+)?(?:ni\s+)?mahalin|nahalin|pinakadaghan\s+nahalin|(?:pinaka)?mabilis\s+(?:na\s+)?(?:maubos|mabenta))\b/],
  ["low_stock", 8, /\b(low\s+(?:in\s+)?stock|low inventory|out of stock|running low|restocking|restock|mababang stock|paubos\s+na\s+at\s+kailangang?\s+i-?reorder|below\s+(?:their\s+)?reorder\s+threshold|paubos|ubos|kulang|gamay na|gamay nga|hapit mahurot|nahurot|hurot|mahurot|naubos|maubos|nahutdan|ubos\s+na\s+kaayo\s+ang\s+gidaghanon|kailangan\s+nang\s+bilhin\s+o\s+i-?restock\s+agad)\b/],
  ["collections", 8, /\b(collections?|repayments?|debt\s+repayments?|payments?\s+sa\s+utang|utang payments?|cash received|customer\s+payments?|na-?collect\w*|pumasok\s+na\s+cash\s+(?:sa\s+drawer)?|total\s+cash\s+payments?|natanggap na pera|nadawat nga kwarta|nakolekt\w*|bayad sa utang|kinsa(?:y)?\s+(?:ang\s+)?(?:ni|nag)bayad|sino(?:ng)?\s+(?:ang\s+)?nagbayad|who\s+paid(?:\s+debt)?|(?:ni|nag)bayad(?:\s+sa\s+utang)?)\b/],
  ["profit", 8, /\b(profit|margin|net income|tubo|ginansya)\b/],
  ["overview", 7, /\b(overview|summary|buod|kumusta|kamusta|kahimtang|balita\s+sa\s+tindahan|nahitabo\s+sa\s+tindahan|(?:dapat|angay)\s+(?:akong\s+|nakong\s+|kong\s+|bang\s+)?(?:bantayan|asikasuhin)|(?:maayo\s+ba\s+ang\s+)?dagan\s+sa\s+tindahan|what\s+should\s+i\s+watch\s+out\s+for|kinahanglan(?:\s+nako)?\s+tan-awon|how is (?:my|our|the) store|hows (?:my|our|the) store|store overview|tindahan overview|ulat ng tindahan|pangkalahatang ulat|kinatibuk nga taho|summary sa tindahan|store\s+performance(?:\s+summary)?|i-?summarize\s+ang\s+kahimtang|executive\s+snapshot)\b/],
  ["sales", 5, /\b(sales|revenue|transactions?|transaksyon|nasulod\s+nga\s+halin|completed\s+transactions|natapos\s+na\s+transaksyon|nabenta|naka-?halin|halina)\b/],
  ["expenses", 5, /\b(expenses?|gastos|gastusin|gasto|galastohan|nagasto\w*|nagastos\w*|recorded spending|bayronon(?:\s+sa\s+kuryente)?|electricity\s+expenses?|transportation\s+expense\w*)\b/],
  ["purchases", 6, /\b(purchases?|kompra|na(?:ka)?-?kompra|pamalit|biniling paninda|gipamalit(?:\s+nga\s+stocks)?|total\s+purchase\s+kompra|gipamalit nga paninda|restock purchases|wholesale(?:\s+inventory)?(?:\s+purchases)?|binili\s+nating\s+paninda|pamimili\s+ng\s+stock)\b/],
  ["debt", 4, /\b(debt|debtors?|utang|receivables?|pautang|pautang\s+sa\s+atin|unpaid\s+balance|owes\s+(?:the\s+)?largest|owes money|balances?|balanse|owes?|kinadak-ang\s+utang|pinakamalaking\s+pautang|(?:kinsa|sino|who)\s+(?:ang\s+)?(?:pinakadako(?:g)?|pinakamalaki|highest|largest|most))\b/],
  ["inventory", 3, /\b(inventory|imbentaryo|imbentoryo|stocks?|products?|produkto|items?|paninda|naa\s+pa[y]?|naa\s+ba[y]?|naay\s+[^\n]{0,80}?\bdiha\b|naay\s+(?:pa\b|available|stock|tinda|baligya)|meron\s+pa(?:ng)?|meron\s+ba(?:ng)?|may\s+[^\n]{0,80}?\bpa\b|may\s+pa\b|available\b|available\s+stock|available\s+pa\s+ba|stock\s+pa\s+ba|do\s+we\s+have|do\s+you\s+have|is\s+there\b|nahabilin|natitira\w*|remaining|pila\s+pa\s+kabuok|pila\s+(?:pa\s+)?(?:ka\s+)?(?:units?|k?abuok)|pila\s+kabuok|ilan\s+pa\s+ang\s+natitirang|how\s+many\s+(?:are\s+)?left|ilan\s+lahat\s+ang\s+aktibong\s+produkto|ilan\s+pa\b|units?|untracked)\b/],
];

export function detectIntent(raw: string): Detection {
  const result = (kind: Detection["kind"], reason?: string): Detection => ({ kind, intents: [], score: 0, reason });
  if (!raw || raw.length > 500 || /[\u0000-\u0008\u000b-\u001f]/.test(raw)) return result("unsupported", "unsupported");
  const t = normalize(stripDates(raw));
  if (!t) return result("unsupported", "unsupported");
  const scope = (
    !/\b((?:ni|nag|gi)?bayad|nangutang|nagpautang|last\s+payment|payments?|repayments?|utang|debt)\b/i.test(t)
      ? t.replace(/\b(naa\s+pa[y]?|naa\s+ba[y]?|meron\s+pa(?:ng)?|meron\s+ba(?:ng)?|may\s+pa|do\s+(?:we|you)\s+have|is\s+there)\s+(?:ang\s+)?(.+)$/, "$1")
      : t
  )
    .replace(/\bpila\s+(?:pa\s+)?(?:ang\s+)?nahabilin\s+nga\s+utang(?:\s+(?:ni|kay|kang|sa))?\s+.+$/i, "utang")
    .replace(!/\b(purchases?|kompra|gastos|expenses?|halin|benta|sales)\b/i.test(t) ? /\b(stock|inventory|available\s+stock|utang|debt|balance|pila\s+(?:pa\s+)?(?:ka\s+)?(?:units?|k?abuok)|pila\s+kabuok|ilan\s+pa\s+ang\s+natitirang|natitirang|nahabilin|pila\s+(?:ang\s+|may\s+)?(?:remaining\s+)?(?:utang|balanse|balance)|remaining\s+balance)\s+(of|for|ni|ng|sa|ang|nga|para\s+sa|si|kay|kang)?\s+.+$/i : /(?!)/, "$1")
    .replace(/\b(?:hurot|nahurot|mahurot|naubos|ubos)\s+na\s+ba\s+(?:ang\s+)?(.+)$/i, "stock")
    .replace(/\bhow\s+many\s+(?:units?\s+)?(?:of\s+)?(.+?)(?:\s+do\s+we\s+have(?:\s+left)?|\s+left)$/i, "stock")
    .replace(/\bhow\s+much\s+(?:outstanding\s+)?debt\s+(?:does\s+)?(?:customer\s+)?(.+?)\s+have\b/i, "utang")
    .replace(/\b(?:may|meron|naa\s+pa[y]?|naa\s+ba[y]?)\s+(?:available\s+(?:stock\s+)?|stock\s+)(?:pa\s+)?(?:ba(?:ng)?\s+)?(?:pa\s+)?(?:ng\s+|sa\s+|para\s+sa\s+)?(.+?)(?:\s+(?:sa\s+)?(?:bodega|shelf|estante|tindahan|atin|natin|nato|diha|boss|lods))*(\?|$)/i, "stock")
    .replace(/\b(available|in\s+stock)\s+pa\s+ba\s+(?:ang\s+)?(?:stock\s+)?(?:ng\s+|sa\s+|para\s+sa\s+)?(.+?)(?:\s+(?:natin|nato))?(\?|$)/i, "stock")
    .replace(/\bnaa\s+pay?\s+available\s+stock\s+para\s+sa\s+(.+?)(?:\s+sa\s+bodega)?(\?|$)/i, "stock")
    .replace(/\bhow\s+much\s+(?:does\s+)?(.+?)\s+owe\b/i, "owe")
    .replace(/^(?:si\s+)?[a-z\s]{1,80}?[,\s]+(pila\s+(?:ang\s+|iyang\s+|kanyang\s+)?(?:utang|balanse|balance))$/i, "$1")
    .replace(/^(?:si\s+)?[a-z\s]{1,80}?[,\s]+(kanus-?a\s+(?:man\s+)?(?:siya\s+)?(?:last\s+|ulihing\s+)?(?:ni)?bayad.*)$/i, "$1")
    .replace(/\b(may|meron)\s+.+?\s+(?:pa\s+ba|ba|pa)(?:\s+tayo)?$/, "$1 pa")
    .replace(/^(?:aling|anong)\s+mga\s+(?:items|paninda|produkto)\s+(.+)$/i, "$1")
    .replace(/\b(last\s+payment|huling\s+bayad|last\s+(?:nagbayad|nibayad)|kanus-?a\s+(?:siya\s+)?(?:last\s+)?(?:ni)?bayad|kailan\s+(?:siya\s+)?(?:huling\s+)?nagbayad|bayad)\s+(?:ni|si|kay|for|of)?\s+.+$/, "$1");
  if (/\b(drop|alter|truncate|pragma|attach|detach|vacuum|select|eval|execute|reset database)\b/.test(t) ||
      (/\b(delete|deleting|erase|erasing|edit|editing|create|change|update|insert|add|remove|refund|void|record\s+(?:sale|utang|expense|payment|transaction|purchase)|send|export|download|upload|pay\s+(?:the\s+)?(?:customer|utang|debt|balance|supplier|bill|account)|to\s+pay|magbayad|bayaran|bayari|tanggalin|burahin|dugang|idugang|magdagdag|i-?delete|i-?refund|i-?void|ibalik|i-?balik|return\s+(?:item|product))\b/.test(scope) && !/\b(?:pila|pilang)\s+pay\b/i.test(t))) return result("rejected", "readonly");
  if (/\b(tax|vat|forecast|predict|historical|inventory value|cost of goods|slow[- ]moving|wala\s+kaayo\s+mahalin|mahina\s+ang\s+benta|least\s+sold)\b/.test(t)) return result("unsupported", "unsupported");
  if (/\b(cogs|cost\s+of\s+goods)\b/.test(t)) return result("clarification", "profit");
  if (/\b(actual\s+cash|cash\s+flow|cashflow|discount|refunds|voids)\b/.test(t) || (/\bdrawer\b/.test(t) && !/\bpumasok\s+na\s+cash\b/.test(t))) return result("clarification", "scope");
  if (/\b(minus|subtract|less)\b/.test(t) && !/\b(more\s+or\s+less)\b/.test(t)) return result("clarification", "scope");
  if (/\b(compare|versus|vs|difference|diperensya)\b/.test(t) && /\b(expenses?|gastos|purchases?|kompra|utang|debt)\b/.test(t) && /\b(sales|halin|benta)\b/.test(t)) return result("clarification", "scope");
  const scored = rules.filter(([, , rule]) => rule.test(scope)).map(([intent, score]) => ({ intent, score }));
  const intents = scored.map(x => x.intent);
  if (intents.includes("purchases")) {
    const at = intents.indexOf("low_stock");
    if (at >= 0) intents.splice(at, 1);
  }
  if (intents.includes("restock_insight")) {
    const atPurchases = intents.indexOf("purchases");
    if (atPurchases >= 0) intents.splice(atPurchases, 1);
    const atLow = intents.indexOf("low_stock");
    if (atLow >= 0) intents.splice(atLow, 1);
  }
  if (intents.includes("top_sellers") || intents.includes("low_stock") || intents.includes("purchases") || intents.includes("restock_insight")) {
    const at = intents.indexOf("inventory");
    if (at >= 0) intents.splice(at, 1);
  }
  if (intents.includes("top_sellers") && /\b(?:pinaka)?mabilis\s+(?:na\s+)?maubos\b/i.test(t)) {
    const at = intents.indexOf("low_stock");
    if (at >= 0) intents.splice(at, 1);
  }
  if (intents.includes("oldest_debt")) {
    const at = intents.indexOf("credit_transactions");
    if (at >= 0) intents.splice(at, 1);
  }
  if (intents.includes("purchases") && intents.includes("expenses") && /\b(?:nagasto|nagastos|gasto)\s+sa\s+pamalit\b/i.test(t)) {
    const at = intents.indexOf("expenses");
    if (at >= 0) intents.splice(at, 1);
  }
  if (intents.includes("purchases") && intents.includes("suppliers") && /\btotal\s+purchase\s+kompra\b/i.test(t)) {
    const at = intents.indexOf("suppliers");
    if (at >= 0) intents.splice(at, 1);
  }
  if (intents.includes("last_payment")) {
    const at = intents.indexOf("collections");
    if (at >= 0) intents.splice(at, 1);
    const atInv = intents.indexOf("inventory");
    if (atInv >= 0) intents.splice(atInv, 1);
  }
  if (intents.includes("stale_debt")) {
    const at = intents.indexOf("collections");
    if (at >= 0) intents.splice(at, 1);
  }
  if (intents.includes("collections") || intents.includes("oldest_debt") || intents.includes("credit_transactions") || intents.includes("stale_debt") || intents.includes("multiple_debts") || intents.includes("last_payment")) {
    const at = intents.indexOf("debt");
    if (at >= 0) intents.splice(at, 1);
  }
  if (intents.includes("collections") && intents.includes("inventory")) {
    const at = intents.indexOf("inventory");
    if (at >= 0) intents.splice(at, 1);
  }
  if (/\b(?:pila|ilan)\s+(?:ang\s+|atong\s+|may\s+)?(?:nahalin|nabenta)\b/i.test(t)) {
    const at = intents.indexOf("top_sellers");
    if (at >= 0) intents.splice(at, 1);
    if (!intents.includes("sales")) {
      intents.push("sales");
      scored.push({ intent: "sales", score: 6 });
    }
  }
  if (intents.includes("collections") || /\b(?:nibayad|nagbayad|gibayad|repayments?|collections?|customer\s+payments?|na-?collect\w*)\b/i.test(t)) {
    const at = intents.indexOf("inventory");
    if (at >= 0) intents.splice(at, 1);
  }
  if (intents.includes("collections")) {
    if (intents.includes("debt") && /\b(debt\s+repayments?|payments?\s+sa\s+utang|bayad\s+sa\s+utang|utang\s+payments?)\b/i.test(t)) {
      const at = intents.indexOf("debt");
      if (at >= 0) intents.splice(at, 1);
    }
    if (intents.includes("sales") && /\btransactions?\b/i.test(t) && !/\b(sales|revenue|halin|benta)\b/i.test(t)) {
      const at = intents.indexOf("sales");
      if (at >= 0) intents.splice(at, 1);
    }
  }
  if (intents.includes("purchases") && intents.includes("expenses")) {
    if (/\b(?:(?:nagasto|gastos|nagastos|gasto)\s+sa\s+(?:kompra|pamimili(?:\s+ng\s+stock)?)|(?:kompra|pamimili(?:\s+ng\s+stock)?)\s+na\s+gastos)\b/i.test(t)) {
      const at = intents.indexOf("expenses");
      if (at >= 0) intents.splice(at, 1);
    }
  }
  if (intents.includes("sales") && intents.includes("inventory")) {
    if (/\b(transactions?|resibo|receipts?|orders?|transaksyon|halin|benta)\b/i.test(t)) {
      const at = intents.indexOf("inventory");
      if (at >= 0) intents.splice(at, 1);
    }
  }
  if (intents.includes("purchases") && intents.includes("inventory")) {
    if (/\b(purchases?|kompra|na(?:ka)?-?kompra|gikompra|wholesale|binili|pamimili)\b/i.test(t)) {
      const at = intents.indexOf("inventory");
      if (at >= 0) intents.splice(at, 1);
    }
  }
  if (intents.includes("best_day") || intents.includes("average_sales")) {
    const at = intents.indexOf("sales");
    if (at >= 0) intents.splice(at, 1);
  }
  if (intents.includes("expense_breakdown")) {
    const at = intents.indexOf("expenses");
    if (at >= 0) intents.splice(at, 1);
  }
  if (intents.includes("suppliers")) {
    const at = intents.indexOf("purchases");
    if (at >= 0) intents.splice(at, 1);
  }
  if (intents.includes("oldest_debt")) {
    const atSales = intents.indexOf("sales");
    if (atSales >= 0) intents.splice(atSales, 1);
    const atDebt = intents.indexOf("debt");
    if (atDebt >= 0) intents.splice(atDebt, 1);
  }
  if ((intents.includes("debt") || intents.includes("oldest_debt")) && intents.includes("inventory")) {
    const at = intents.indexOf("inventory");
    if (at >= 0) intents.splice(at, 1);
  }
  if (/utang sales\b/.test(scope) && intents.includes("debt")) intents.splice(intents.indexOf("debt"), 1);
  if (intents.includes("overview") && intents.length > 1) intents.splice(intents.indexOf("overview"), 1);
  const payments = [/\b(cashless|gcash|maya)\b/, /\bcash\b/, /\b(credit|utang)\b/].filter(re => re.test(scope) || re.test(t));
  if (/\b(kita|halin|benta)\b/.test(t) && !intents.includes("sales") && !intents.includes("profit") && !intents.includes("best_day") && !intents.includes("average_sales")) {
    if (/\b(vs|versus|kumpara|kaysa|kaysang|tandi|itandi|batok|compared)\b/i.test(t) && !/\b(kita|profit|tubo|ginansya)\b/i.test(t)) {
      intents.push("sales");
      scored.push({ intent: "sales", score: 6 });
    } else if (payments.length > 0 || /\b(?:atong\s+halin|halin\s+nato|benta\s+natin|kabuuang\s+benta|ating\s+benta|kabuuang\s+halin)\b/i.test(t) || /\b(?:atong\s+halin\s+ganihang\s+buntag|halin\s+ganihang\s+buntag)\b/i.test(raw)) {
      intents.push("sales");
      scored.push({ intent: "sales", score: 6 });
    } else {
      return result("clarification", "sales_or_profit");
    }
  }
  if (intents.includes("sales") && intents.includes("inventory")) {
    if (/\b(transactions?|resibo|receipts?|orders?|transaksyon|halin|benta)\b/i.test(t)) {
      const at = intents.indexOf("inventory");
      if (at >= 0) intents.splice(at, 1);
    }
  }
  if (!intents.length) return result("unsupported", "unsupported");
  if (!intents.includes("stale_debt") && /\b(not|except|excluding|without|hindi|dili|wag|huwag)\b/.test(scope)) return result("clarification", "scope");
  if (payments.length > 1 && intents.includes("sales")) return result("clarification", "scope");
  let rest = scope;
  for (const [, , rule] of rules) rest = rest.replace(new RegExp(rule.source, "g"), " ");
  if (intents.includes("debt") || intents.includes("oldest_debt") || intents.includes("credit_transactions")) rest = rest.replace(/\b(customers?|mga)\b/g, " ");
  rest = rest
    .replace(/\b(vs|versus|batok|lowest|pinakamababa|pinakadako|pinakamalaki|largest|biggest|og|compare|comparing|comparison|difference|diperensya|growth|decline|increase|decrease|saka|pagsaka|us-os|pag-us-os|baba|pagbaba|kaysa|kumpara|tandi|itandi|labaw|higher|lower|greater|more|percent|percentage|porsyento|dako|gamay|malaki|maliit|asa|ana|alin|which|peak|average|daily|kasagaran|karaniwang|matag|bawat|kada|araw-araw|adlaw-adlaw|unahon|unaha|unahan|bantayan|prioridad|priority|fast|slow|selling|low|breakdown|category|categories|kategoriya|repayments?|overdue|recently|haven'?t|show|completed|total|please|report|how|much|many|who|which|what|where|when|why|is|are|was|were|do|does|did|can|could|doing|has|have|had|having|with|all|any|our|my|the|a|an|in|on|at|of|for|by|to|from|through|about|and|or|plus|its|that|this|these|those|product|products|item|items|customer|customers|debtor|debtors|store|business|dashboard|overview|summary|today|yesterday|status|left|available|quantity|need|ang|mga|ng|nang|sa|si|kay|ni|ko|mo|niya|natin|namin|ninyo|nila|akin|atin|amin|iyo|inyo|kanya|kanila|ito|ire|iyan|iyon|dito|diyan|doon|pila|pilang|ka|unsa|unsang|unsay|kinsa|kinsang|kinsay|naa|naay|duna|dunay|aduna|adunay|pa|pay|ba|bay|bang|pala|na|nga|naman|kaya|muna|din|rin|daw|raw|yata|po|opo|bitaw|gani|gyud|jud|pod|pud|baya|man|diay|lagi|unta|kaha|hinuon|palihog|pakisuyo|paki|bro|boss|bai|pre|tol|lods|kuya|ate|maam|sir|uy|oy|tindahan|negosyo|paninda|produkto|baligya|taho|ulat|buod|kahimtang|tan-aw|tan-awa|tanawon|tingnan|patingin|ipakita|pakita|list|lista|listahan|ihap|bilang|record|recorded|operating|current|outstanding|restock|net|tunay|tinuod|cashless|cash|credit|utang|tubo|ginansya|gastos|gastusin|gasto|galastohan|kompra|biniling|gipamalit|halin|benta|sales|bayad|natanggap|nadawat|pera|kwarta|nakolekta|nakolektang|pinaka|pinakadaghan|daghan|pinakamarami|marami|maraming|pinakamabenta|mabenta|kusog|mahalin|hapit|mahurot|hurot|naubos|ubos|paubos|kulang|gamay|atong|nato|ta|among|amoa|namo|mi|kamo|ila|ilaha|ilang|inyo|inyoha|inyong|imo|imoa|imong|ako|akoa|akong|kini|kani|niini|niana|diri|diha|didto|ha|no|eh|ano|anong|alin|sino|giunsa|paano|kung|unya|pangkalahatang|kinatibuk-ang|kinatibuk|magkano|kabuuang|ilan|may|hanggang|hangtod|lahat|highest|most|oldest|longest|pinakagamy|pinakagamay|pinakadugay|pinakamatagal|pinakauna|pinakaunang|nangutang|nagpautang|kabayad|tanan|tanang|complete|ever|sukad|panahon|opening|since|adlaw|adlawa|adlawng|araw|next|sunod|pahina|page|previous|prev|miagi|nakaraan|bumalik|susunod|carry|performance|made|give|natitirang|pinakamalaking|napunta|dapat|asikasuhin|lagay|balita|bantayan|nahitabo|kinahanglan|kabuok|ibinayad|gibayad|linggo|buwana|buwan|buntag|buntaga|umaga|kahapon|gahapon|ngayon|karon|today|yesterday|transaksyon|transactions?|iyang|iya|kanyang|carry|have|give|me|performance|bai|bay|kuya|ate|boss|pre|okay|ra|ayos|most|we|o|siya|siyay|she|he|they|nating|tinda|nalang|adtong|adton|noong|nong|units?|lang|make|did|were|our|show|me|can|you|currently|check|daw|kung|lods|boss|kuya|ate|po|opo|naman|diha|may|man|angay|nakong|dagan|pamalit|pumasok|kuryente|suki|tawo|tao|estante|bodega|naka|thru|through|down|collected|revenue|unpaid|outstanding|recorded|sukad|sugod|overall|lahat|nito|atin|day|uban|aduna|adto|items|transactions|transaksyon|paninda|resibo|tagpila|kaayo|gidaghanon|ug|walay|wala|tracking|mula|nakatala|agad|operational|purchased|single|paninda|ating|natin|atin|listahan|kuryente|diri|kanus|kanusa|nahitabo|kailangan|kailangang|reorder|i-reorder|receive|received|naging|aling|sinong|drawer|pag|suki|shelf|bodega|lods|boss|electricity|transportation|pamimili|binili|wholesale|pumasok|pinakaoldest|threshold|active|unpaid|breakdown|na-collect|payments|kaninang|umaga|buntag|buntaga|hapon|kagabi|gabii|tonight|snapshot|performance|pangkalahatang|para|araw|ito|flow|provide|executive|all|cash|debt|repayment|repayments|collected|collect|transaction|transactions|order|orders|if|projected|projection|expected|forecast|estimate|estimated)\b/g, " ").replace(/\bna\s+lang\b/g, " ").replace(/[./-]/g, " ").trim();
  if (intents.includes("profit")) rest = rest.replace(/\b(gross|net|projected|projection|expected|forecast|estimate|estimated)\b/g, " ").trim();
  if (rest) return result("clarification", "scope");
  if (intents.length > 1 && !/\b(and|at|ug|pati|plus)\b/.test(t)) return result("clarification", "scope");
  return { kind: "request", intents, score: Math.max(...scored.map(x => x.score)) };
}
