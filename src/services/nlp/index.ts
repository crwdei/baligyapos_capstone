import { localKey, parseComparisonDates, parseDates, stripDates } from "./dates";
import { resolveEntity } from "./entities";
import { detectIntent } from "./intents";
import { languageOf, normalize } from "./normalize";
import { entityCatalog, queryRequest, readOnlyDb } from "./queries";
import type { ReadDb } from "./queries";
import { formatResponse, message } from "./responses";
import type { Answer, DateRange, EntityRef, Request } from "./types";

function cleanEntityCandidate(s: string): string {
  let out = s
    .replace(/\b(?:nahabilin|nabilin)\s+(?:nga|sa)\s+/gi, " ")
    .replace(/\b(?:sa\s+)?(?:tindahan|bodega|shelf|estante|atin|natin|nato|atong|ating)\b/gi, " ")
    .replace(/\b(?:do\s+we\s+have(?:\s+left)?|left|(?:sa\s+)?(?:atong\s+|ating\s+|iyang\s+)?listahan)\b/gi, " ")
    .replace(/^(?:utang\s+(?:ni|kay|kang|sa)?|balanse\s+(?:sa\s+utang\s+ni|sa)?)\s+/i, " ")
    .replace(/[,\s]+(?:pila\s+(?:pa|man|ang)|kanus-?a|kailan|how\s+much).*$/i, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Strip polite fillers and particles ONLY at word edges (preserving names like "PO-123", "Boss Coffee", "Raw Sugar")
  out = out
    .replace(/^(?:please|palihog)\s+/i, "")
    .replace(/^(?:boss|bro|lods|kuya|ate),\s*/i, "")
    .replace(/^(?:po|opo|ba|naman|daw|raw|pala|kasi)\s+(?=(?:of|for|ni|ng|sa|ang|nga|si|kay|kang)\b)/i, "")
    .replace(/^(?:si|ni|kay|kang|sa|mang|aling|noy|nang|tiya|tiyo)\s+/i, "")
    .trim();

  while (
    /(?:^|\s)(?:please|palihog|bro|boss|lods|kuya|ate|po|opo|naman|ba|daw|raw|pala|kasi|diha|karon|ngayon|tayo|nato|natin)(?!-)$/i.test(out)
  ) {
    const next = out
      .replace(/\s+(?:please|palihog|bro|boss|lods|kuya|ate|po|opo|naman|ba|daw|raw|pala|kasi|diha|karon|ngayon|tayo|nato|natin)(?!-)$/i, "")
      .trim();
    if (next === out) break;
    out = next;
  }

  return out.replace(/\s+/g, " ").trim();
}

function entityHint(text: string, request?: Request): string | undefined {
  const quote = text.match(/["“]([^"”]+)["”]/);
  if (quote?.[1]?.trim()) return quote[1].trim();
  const t = stripDates(text);
  const howManyMatch = t.match(/\bhow\s+many\s+(?:units?\s+)?(?:of\s+)?(.+?)(?:\s+do\s+we\s+have(?:\s+left)?|\s+left)$/i);
  if (howManyMatch) {
    const name = cleanEntityCandidate(howManyMatch[1]);
    if (name && !/^(the |mga )?(customers?|products?|produkto|store|tindahan|stocks?|imbentaryo|are|is|there|left|units?)$/i.test(name)) return name;
  }
  const match = t.match(/\b(?:stock|inventory|available\s+stock|utang|debt|balance|collections?|sales|purchases|kompra|expenses|gastos|bayad|nibayad|nagbayad|last\s+payment|huling\s+bayad|ulihing\s+bayad|pila\s+(?:pa\s+)?(?:ka\s+)?(?:units?|k?abuok)|pila\s+kabuok|ilan\s+pa\s+ang\s+natitirang)\s+(?:of|for|ni|ng|sa|ang|nga|si|kay|kang)?\s+(.+)$/i);
  if (match) {
    const name = cleanEntityCandidate(match[1]);
    return /^(the |mga )?(customers?|products?|produkto|store|tindahan|stocks?|imbentaryo|suki|tinda|paninda|total\s+restock\s+purchases|restock\s+purchases|purchases|kompra|pamimili(?:\s+ng\s+stock)?|gipamalit|utang|bayad|sales|expenses|gastos|tanan|lahat|everyone|all)$/i.test(name) ? undefined : name;
  }
  const frontedMatch = t.match(/^(?:si\s+)?([a-z0-9\s-]+?)[,\s]+(?:pila\s+(?:ang\s+|iyang\s+|kanyang\s+)?(?:remaining\s+)?(?:utang|balanse|balance)|kanus-?a\s+(?:man\s+)?(?:siya\s+)?(?:last\s+|ulihing\s+)?(?:ni)?bayad|kailan\s+(?:siya\s+)?(?:huling\s+)?nagbayad)/i);
  if (frontedMatch && !/\b(he|she|they|it|siya|niya|kanya|iya|its|store|tindahan|stocks?|inventory|utang|debt|balance)\b/i.test(frontedMatch[1])) {
    const name = cleanEntityCandidate(frontedMatch[1]);
    if (name && !/^(the |mga )?(customers?|products?|produkto|store|tindahan|stocks?|imbentaryo|suki|tinda|paninda|total\s+restock\s+purchases|restock\s+purchases|purchases|kompra|pamimili(?:\s+ng\s+stock)?|gipamalit|utang|bayad|sales|expenses|gastos|tanan|lahat|everyone|all)$/i.test(name)) return name;
  }
  const dislocatedMatch = t.match(/\butang\s+si\s+([a-z0-9\s-]+?)(?:\s+(?:today|todays|ngayong araw|ngayon|karong adlawa|karon|yesterday|yesterdays|kahapon|gahapon|adtong|adton|noong|nong))?(\?|$)/i);
  if (dislocatedMatch && !/\b(he|she|they|it|siya|niya|kanya|iya)\b/i.test(dislocatedMatch[1])) {
    return cleanEntityCandidate(dislocatedMatch[1]);
  }
  const oweMatch = t.match(/\bhow\s+much\s+(?:does\s+)?(.+?)\s+owe\b/i);
  if (oweMatch && !/\b(he|she|they|it|siya|niya|kanya|iya)\b/i.test(oweMatch[1])) return cleanEntityCandidate(oweMatch[1]);
  if (request?.intents?.includes("inventory")) {
    const stativeMatch = t.match(/\b(?:hurot|nahurot|mahurot|naubos|ubos)\s+na\s+ba\s+(?:ang\s+)?(.+)$/i);
    if (stativeMatch && !/\b(stock|stocks|inventory|store|tindahan)\b/i.test(stativeMatch[1])) {
      const name = cleanEntityCandidate(stativeMatch[1]);
      if (name) return name;
    }
    const followEntity = t.match(/^(?:and|what\s+about|how\s+about|paano\s+naman|paano\s+kung|unya|ug|sa)\s+(.+?)(\?|$)/i);
    if (followEntity && !/\b(its|it|that|this|stock|stocks|inventory|utang|debt|balance)\b/i.test(followEntity[1])) {
      const name = cleanEntityCandidate(followEntity[1]);
      if (name && !/^(the |mga )?(customers?|products?|produkto|store|tindahan|stocks?|imbentaryo|nahurot|hurot|paubos|kulang|low\s+stock|out\s+of\s+stock|purchases|adtong|adton|noong|nong|gahapon|kahapon|karon|ngayon)$/i.test(name)) {
        return name;
      }
    }
    const availMatch =
      t.match(/\b(?:naa\s+pa[y]?|naa\s+ba[y]?|meron\s+pa(?:ng)?|meron\s+ba(?:ng)?|may\s+(?:pa\b|ba\b|available|stock))\s+(?:(?:available\s+)?(?:stock\s+)?(?:pa\s+)?(?:ba(?:ng)?\s+)?(?:pa\s+)?(?:ng\s+|sa\s+|para\s+sa\s+)?)?(.+?)(?:\s+(?:sa\s+)?(?:bodega|shelf|estante|tindahan|atin|natin|nato|diha|boss|lods))*(\?|$)/i) ??
      t.match(/\b(?:do\s+we\s+have|is\s+there)\s+(?:any\s+)?(?:stock\s+(?:of|for)\s+)?(.+?)(?:\s+in\s+stock|\s+available)?(?:\s+(?:sa\s+)?(?:bodega|shelf|estante|tindahan|atin|natin|nato|diha|boss|lods))*(\?|$)/i) ??
      t.match(/\b(?:may|meron)\s+(.+?)\s+(?:pa\s+ba|ba|pa)(?:\s+tayo)?(\?|$)/);
    if (availMatch) {
      const name = cleanEntityCandidate(availMatch[1]);
      return /^(the |mga )?(customers?|products?|produkto|store|tindahan|stocks?|imbentaryo|nahurot|hurot|paubos|kulang|low\s+stock|out\s+of\s+stock|suki|tinda|paninda|total\s+restock\s+purchases|restock\s+purchases|purchases|kompra|utang|bayad|sales|expenses|gastos|tanan|lahat|everyone|all)$/i.test(name)
        ? undefined
        : name;
    }
  }
  return undefined;
}

export function createNlpSession() {
  let previous: Request | undefined;
  let pending: { request: Request; type: EntityRef["type"]; ids: number[] } | undefined;
  let metricRange: DateRange | undefined;
  let recentRanges: DateRange[] = [];
  let recentProductIds: number[] = [];
  let recentCustomer: EntityRef | undefined;
  let lastAt = 0;
  let lastDay = "";
  let version = 0;
  function reset() {
    previous = undefined; pending = undefined; metricRange = undefined; recentRanges = []; recentProductIds = []; recentCustomer = undefined; lastAt = 0; lastDay = ""; version++;
  }

  async function ask(db: ReadDb, raw: string, now = new Date()): Promise<Answer> {
    if (lastAt && (now.getTime() - lastAt > 300000 || now.getTime() < lastAt || localKey(now) !== lastDay)) reset();
    const run = ++version;
    lastAt = now.getTime(); lastDay = localKey(now);
    const started = performance.now();
    let parseMs = 0;
    let retrievalMs = 0;
    let formatMs = 0;
    let request: Request | undefined;
    let initialHint: string | undefined;
    const language = languageOf(raw);
    function finish(kind: Answer["kind"], reason: string, choices?: Answer["choices"]): Answer {
      const formatStart = performance.now();
      const text = message(reason, request?.language ?? language) + (choices ? `\n${choices.map(c => `#${c.id} ${c.name}`).join("\n")}` : "");
      formatMs += performance.now() - formatStart;
      return { kind, text, request, choices, timings: { parseMs: parseMs || performance.now() - started - retrievalMs - formatMs, retrievalMs, formatMs } };
    }
    if (!raw || raw.length > 500 || /[\u0000-\u0008\u000b-\u001f]/.test(raw)) {
      return finish("unsupported", "unsupported");
    }
    const t = normalize(raw);
    if (/^(new topic|reset|start over|bagong paksa|bag-ong hilisgutan)$/.test(t)) {
      reset(); return finish("clarification", "context");
    }
    const follow = /^(and|what about|how about|paano naman|paano kung|unya|ug|at|pila pud|paano)\b/.test(t) || /\b(its|that product|that customer|siya|niya|kaniya)\b/.test(t);
    const detection = detectIntent(raw);
    if (detection.kind === "rejected") { previous = undefined; pending = undefined; metricRange = undefined; recentRanges = []; return finish("rejected", "readonly"); }
    const isWhichHigher = /\b(asa\s+(?:ang\s+)?mas\s+dako|alin\s+(?:ang\s+)?mas\s+malaki|which\s+(?:is|one\s+is|was)?\s*(?:higher|bigger|larger|greater)|mas\s+dako|mas\s+malaki|asa\s+(?:ang\s+)?mas\s+(?:gamay|ubos)|alin\s+(?:ang\s+)?mas\s+mababa|which\s+(?:is|one\s+is|was)?\s*(?:lower|smaller|lesser))\b/i.test(t);
    const isDiff = /\b(difference|diperensya|deperensya|diff|kaibahan)\b/i.test(t);
    const isPercent = /\b(percent|percentage|porsyento|bahagdan|ka\s+percent)\b/i.test(t);
    const isComparisonFollow = isWhichHigher || isDiff || isPercent;
    const cmpDates = parseComparisonDates(raw, now);
    const parsed = parseDates(raw, now);
    const bareFollow = !stripDates(raw).replace(/\b(and|what about|how about|paano naman|paano|eh|unya|ug|at|adtong|adton|noong|nong|kanang|please|palihog|bro|boss|bai)\b/g, "").trim();
    const isCorrection = /\b(akong\s+pasabot|ibig\s+(?:kong\s+)?sabihin|i\s+meant|pasabot)\b/i.test(raw);
    const onlyDate = parsed.explicit && parsed.kind === "ok" && bareFollow;
    const isPagination = /^(next|show next|sunod|ipakita ang sunod|kasunod|susunod|susunod na pahina|next page|sunod nga pahina|previous|prev|miagi|nakaraan|previous page|unang pahina|bumalik|balik sa unahan)$/i.test(t);
    const selection = !isPagination && pending && (detection.kind === "unsupported" || /^#?\d+$/.test(raw.trim()));
    if (cmpDates) {
      if (detection.kind === "clarification") {
        previous = undefined;
        pending = undefined;
        recentRanges = [];
        return finish("clarification", detection.reason ?? "scope");
      }
      if (detection.kind !== "request" || !detection.intents.includes("sales") || detection.intents.length > 1) {
        previous = undefined;
        pending = undefined;
        recentRanges = [];
        return finish("clarification", "scope");
      }
      const mode = isWhichHigher ? "which_higher" : isPercent ? "percent" : isDiff ? "diff" : "full";
      const payment = (/\bcashless\b/.test(t) ? "CASHLESS" : /\b(credit|utang)\b/.test(t) && !/\butang\s+payments?\b/.test(t) ? "UTANG" : /\bcash\b/.test(t) ? "CASH" : undefined);
      request = { intents: ["sales"], range: cmpDates.first, explicitRange: true, compareWith: cmpDates.second, comparisonMode: mode, payment, language, page: 1 };
    } else if (
      isComparisonFollow &&
      !selection &&
      !isPagination &&
      !parsed.explicit &&
      (
        detection.kind === "unsupported" ||
        (detection.kind === "request" && detection.intents.every(i => i === "sales")) ||
        (detection.kind === "clarification" && detection.reason === "sales_or_profit")
      )
    ) {
      if (previous && previous.intents.includes("sales") && recentRanges.length >= 2) {
        const [rA, rB] = recentRanges;
        const [first, second] = rA.from >= rB.from ? [rA, rB] : [rB, rA];
        const mode = isWhichHigher ? "which_higher" : isPercent ? "percent" : isDiff ? "diff" : "full";
        request = {
          intents: ["sales"],
          range: first,
          compareWith: second,
          comparisonMode: mode,
          payment: previous.payment,
          language: language === "en" && previous ? previous.language : language,
          page: 1,
        };
      } else {
        pending = undefined;
        previous = undefined;
        recentRanges = [];
        return finish("clarification", "context");
      }
    } else if (isPagination) {
      if (previous && (previous.intents.includes("debt") || previous.intents.includes("credit_transactions") || previous.intents.includes("inventory") || previous.intents.includes("low_stock") || previous.intents.includes("stale_debt"))) {
        const isPrev = /^(previous|prev|miagi|nakaraan|previous page|unang pahina|bumalik|balik sa unahan)$/i.test(t);
        const currentPage = previous.page ?? 1;
        const newPage = isPrev ? Math.max(1, currentPage - 1) : currentPage + 1;
        request = { ...previous, page: newPage, language: language === "en" ? previous.language : language };
      } else {
        pending = undefined; previous = undefined; recentRanges = []; recentProductIds = []; recentCustomer = undefined; return finish("clarification", "context");
      }
    } else if (metricRange && /^(sales|benta|halin|profit|tubo|ginansya)$/i.test(t)) {
      const isSales = /^(sales|benta|halin)$/i.test(t);
      request = { intents: [isSales ? "sales" : "profit"], range: metricRange, language, page: 1 };
    } else if (selection && pending) {
      request = { ...pending.request, language: language === "en" ? pending.request.language : language };
    } else if (detection.kind === "request") {
      const inherited = (follow || onlyDate) ? previous : undefined;
      const metricChoice = detection.intents.length === 1 && ["sales", "profit"].includes(detection.intents[0]);
      initialHint = selection || isPagination ? undefined : entityHint(raw, { intents: detection.intents, range: parsed.range ?? { from: localKey(now), to: localKey(now) }, language, page: 1 });
      const refersBack = /\b(its|that product|that customer|siya|siyay|niya|kaniya|kanya|kanyang|iya|iyang|he|she|they|his|her|their)\b/.test(t);
      const refersToRecentProducts = !initialHint && (/\b(ana|nila|kanila|of\s+those|among\s+them|sa\s+mga\s+kini|ilang|their|them)\b/i.test(t) || (recentProductIds.length > 0 && /\b(left|nahabilin|natitira)\b/i.test(t)));
      const intents = inherited && refersBack && inherited.intents.includes("low_stock") && detection.intents.length === 1 && detection.intents[0] === "inventory" ? inherited.intents : detection.intents;
      request = {
        intents,
        range: inherited?.range ?? (metricChoice ? metricRange : undefined) ?? parsed.range ?? { from: localKey(now), to: localKey(now) },
        explicitRange: inherited?.range ? inherited.explicitRange : undefined,
        language,
        page: 1,
      };
      if (recentProductIds.length > 0 && refersToRecentProducts) {
        if (request.intents.includes("top_sellers") || request.intents.includes("inventory") || request.intents.includes("low_stock")) {
          request.productIds = recentProductIds;
        }
      }
      if (request.intents.includes("last_payment") || request.intents.includes("debt")) {
        if (!request.entity && (refersBack || follow || bareFollow) && recentCustomer) {
          request.entity = recentCustomer;
        }
      }
      if (refersBack && !request.entity && !recentCustomer && !initialHint) {
        if (request.intents.includes("last_payment") || request.intents.includes("debt")) {
          pending = undefined; previous = undefined; metricRange = undefined;
          return finish("clarification", "context");
        }
      }
      if (inherited && request.intents.every(i => inherited.intents.includes(i))) {
        request.entity = inherited.entity;
        request.payment = inherited.payment;
        request.onlyOut = inherited.onlyOut;
      } else if (inherited && refersBack && inherited.entity && !request.intents.includes("last_payment") && !request.intents.includes("collections")) {
        return finish("clarification", "scope");
      }
      if (onlyDate || (follow && bareFollow)) {
        request.compareWith = undefined;
        request.comparisonMode = undefined;
      }
    } else if ((onlyDate || (follow && bareFollow) || isCorrection) && previous && (detection.kind === "unsupported" || isCorrection)) {
      request = { ...previous, language: language === "en" ? previous.language : language };
      request.compareWith = undefined;
      request.comparisonMode = undefined;
      if (parsed.range) request.range = parsed.range;
    } else if (follow && previous && detection.kind === "unsupported" && (
      (previous.intents.includes("sales") && /\b(cashless|cash|credit|utang)\b/i.test(t)) ||
      (previous.intents.includes("inventory") && !/\b(weather|bitcoin|crypto|gasoline|presyo)\b/i.test(t))
    )) {
      if (previous.intents.includes("sales") && /\b(cashless|cash|credit|utang)\b/i.test(t)) {
        const payment = /\bcashless\b/i.test(t) ? "CASHLESS" : /\b(credit|utang)\b/i.test(t) ? "UTANG" : "CASH";
        request = { ...previous, payment, language: language === "en" ? previous.language : language };
      } else if (previous.intents.includes("inventory")) {
        request = { ...previous, entity: undefined, language: language === "en" ? previous.language : language };
      }
    } else {
      previous = undefined; pending = undefined; recentRanges = []; recentCustomer = undefined; recentProductIds = [];
      if (detection.reason === "sales_or_profit" && parsed.kind === "ok") metricRange = parsed.range;
      else metricRange = undefined;
      if (detection.reason === "sales_or_profit" && parsed.kind !== "ok") return finish("clarification", "date");
      if (detection.kind === "clarification") return finish("clarification", detection.reason ?? "scope");
      if (follow || onlyDate) return finish("clarification", "context");
      return finish("unsupported", "unsupported");
    }
    if (!request) return finish("unsupported", "unsupported");
    if (request.intents.includes("profit")) { pending = undefined; previous = undefined; metricRange = undefined; return finish("limitation", "profit"); }
    const hint = initialHint ?? (selection || isPagination ? undefined : entityHint(raw, request));
      // Bare barcode/name numbers are entities, not years.
      const dates = hint ? parseDates(normalize(raw).replace(normalize(hint), ""), now) : parsed;
      if (!selection && !isPagination && !request?.compareWith && dates.kind !== "ok") { pending = undefined; previous = undefined; metricRange = undefined; return finish("clarification", "date"); }
      if (!selection && !isPagination && !request?.compareWith && dates.explicit && dates.range) {
        request.range = dates.range;
        request.explicitRange = true;
      }
      if (dates.allTime) {
      if (request.intents.includes("top_sellers")) {
        request.allTime = true;
      } else {
        pending = undefined; previous = undefined; metricRange = undefined; return finish("clarification", "date");
      }
      }
      if (
        request.range.timeOfDay &&
        request.intents.some(i => ["overview", "purchases", "expenses", "expense_breakdown", "suppliers", "best_day", "average_sales", "restock_insight"].includes(i))
      ) {
        pending = undefined; previous = undefined; metricRange = undefined;
        return finish("limitation", "subday_unsupported");
      }
      if (request.intents.includes("oldest_debt")) request.oldestDebt = true;
      if (request.intents.includes("best_day") && (!dates.explicit || request.range.from === request.range.to)) {
      pending = undefined; previous = undefined; metricRange = undefined; return finish("clarification", "date");
      }
      metricRange = undefined;
      if (request.intents.includes("profit")) { pending = undefined; previous = undefined; return finish("limitation", "profit"); }
      const currentOnly = request.intents.some(i => ["inventory", "low_stock", "debt"].includes(i));
      if (dates.explicit && (request.range.from !== request.range.to || request.range.to !== localKey(now)) && currentOnly) {
      pending = undefined; previous = undefined; return finish("clarification", "scope");
      }
      if (/\bcashless\b/.test(t) && request.intents.includes("sales")) request.payment = "CASHLESS";
      else if (/\b(credit|utang) sales\b/.test(t)) request.payment = "UTANG";
      else if (/\bcash\b/.test(t) && request.intents.includes("sales")) request.payment = "CASH";
      if (/\b(out of stock|hurot na|naubos na|ubos na|nahurot|zero stock|walang stock)\b/.test(t)) request.onlyOut = true;
      if (/\b(pinakadaghan|pinakamarami|highest stock|most stock|pinakamataas)\b/.test(t)) request.highestStock = true;
      if (/\b(pinakagamay|pinakamababa|lowest stock)\b/.test(t)) request.lowestStock = true;
      if (/\butang sales\b/.test(t)) request.intents = request.intents.filter(i => i !== "debt");
      if (request.intents.includes("last_payment") && !request.entity && !hint && !selection) {
      pending = undefined; previous = undefined; metricRange = undefined;
      return finish("clarification", "context");
      }
      if (hint && (request.intents.length !== 1 || !["inventory", "debt", "last_payment"].includes(request.intents[0]))) return finish("clarification", "scope");
    parseMs = performance.now() - started;
    const retrievalStart = performance.now();
    try {
      if (hint || selection) {
        const type = selection && pending ? pending.type : (request.intents.includes("debt") || request.intents.includes("last_payment")) ? "customer" : "product";
        const rows = await entityCatalog(readOnlyDb(db), type);
        const selectable = selection && pending
          ? pending.ids.map(pid => rows.find(r => r.id === pid)).filter((r): r is NonNullable<typeof r> => Boolean(r))
          : rows;
        const trimmedSel = raw.trim();
        const hasHash = Boolean(selection && /^#\d+$/.test(trimmedSel));
        const id = selection ? trimmedSel.match(/^#?(\d+)$/)?.[1] : undefined;
        const byId = id
          ? (selectable.find(r => r.id === Number(id)) || (!hasHash ? selectable[Number(id) - 1] : undefined))
          : undefined;
        const match = byId
          ? { kind: "exact" as const, entity: byId }
          : hasHash
          ? { kind: "missing" as const }
          : resolveEntity(selectable, hint ?? raw);
        if (match.kind === "missing") {
          if (!(selection && pending)) pending = undefined;
          previous = undefined;
          retrievalMs = performance.now() - retrievalStart;
          return finish("not_found", "missing");
        }
        if (match.kind === "ambiguous") {
          // Keep IDs only. Names are fetched again when user selects a record.
          if (run === version) pending = { request, type, ids: match.candidates.map(c => c.id) };
          previous = undefined;
          retrievalMs = performance.now() - retrievalStart;
          return finish("clarification", "entity", match.candidates.slice(0, 10).map(c => ({ id: c.id, name: c.name })));
        }
        request.entity = { type, id: match.entity.id };
      }
      const data = await queryRequest(db, request);
      const actualPage = data.inventory?.page ?? data.debt?.page ?? data.low_stock?.page ?? data.stale_debt?.page ?? data.credit_transactions?.page;
      if (actualPage !== undefined) request.page = actualPage;
      retrievalMs = performance.now() - retrievalStart;
      const formatStart = performance.now();
      const text = formatResponse(data, request);
      formatMs = performance.now() - formatStart;
      if (run === version) {
        if (request.compareWith) {
          recentRanges = [request.range, request.compareWith];
        } else if (request.intents.includes("sales") && request.range) {
          const cur = request.range;
          if (previous && previous.payment !== request.payment) {
            recentRanges = [cur];
          } else {
            recentRanges = [cur, ...recentRanges.filter(r => r.from !== cur.from || r.to !== cur.to)].slice(0, 4);
          }
        } else {
          recentRanges = [];
        }
        if (data.low_stock?.products) {
          recentProductIds = data.low_stock.products.map(p => p.id);
        } else if (data.inventory?.products) {
          recentProductIds = data.inventory.products.map(p => p.id);
        } else if (data.top_sellers) {
          recentProductIds = data.top_sellers.map(p => p.id);
        } else if (!request.intents.some(i => ["inventory", "low_stock", "top_sellers"].includes(i))) {
          recentProductIds = [];
        }
        if (request.entity?.type === "customer") {
          recentCustomer = request.entity;
        } else if (request.intents.includes("debt") && data.debt?.customers?.length && /\b(pinakadako|pinakamalaki|highest|largest|most)\b/i.test(raw)) {
          const topC = data.debt.customers[0];
          recentCustomer = { id: topC.id, type: "customer" };
        } else if (request.intents.includes("oldest_debt") && data.oldest_debt?.customer_id) {
          recentCustomer = { id: data.oldest_debt.customer_id, type: "customer" };
        } else if (request.intents.includes("credit_transactions") && data.credit_transactions?.customers?.length === 1 && data.credit_transactions.customers[0].customer_id) {
          recentCustomer = { id: data.credit_transactions.customers[0].customer_id, type: "customer" };
        } else if (!request.intents.includes("debt") && !request.intents.includes("last_payment") && !request.intents.includes("oldest_debt") && !request.intents.includes("credit_transactions")) {
          recentCustomer = undefined;
        }
        previous = request;
        pending = undefined;
      }
      return { kind: "answer", text, request, data, timings: { parseMs, retrievalMs, formatMs } };
    } catch {
      retrievalMs = performance.now() - retrievalStart;
      if (run === version) { previous = undefined; pending = undefined; metricRange = undefined; recentRanges = []; recentProductIds = []; recentCustomer = undefined; }
      return finish("error", "error");
    }
  }
  return { ask, reset };
}

export type { Answer } from "./types";
