import type { Language } from "./types";

export function normalize(text: string): string {
  const clean = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[’']/g, "").replace(/[^\p{L}\p{N}\s./-]/gu, " ").replace(/\s+/g, " ").trim();
  // Safe canonical typo normalization for high-frequency dialectal & phonetic variations
  return clean
    .replace(/\bpinaka\s*-\s*/g, "pinaka")
    .replace(/\bnagpa\s*-\s*utang\b/g, "nagpautang")
    .replace(/\bnag\s*-\s*utang\b/g, "nangutang")
    .replace(/\bpa\s*-\s*utang\b/g, "pautang")
    .replace(/\b(k[au]m[us]*ta|musta|kamuta|kumuta|kumsta)\b/g, "kumusta")
    .replace(/\b(stocks|istak|imbentoryo)\b/g, "stock")
    .replace(/\b(balanse|balansi)\b/g, "balance")
    .replace(/\botang\b/g, "utang")
    .replace(/\b(sles|slaes|saels|salse)\b/g, "sales")
    .replace(/\b(gcash|maya|e-wallet|ewallet)\b/g, "cashless")
    .replace(/\b(expences|expenes|expnses)\b/g, "expenses")
    .replace(/\b(compra|kumpra)\b/g, "kompra")
    .replace(/\b(utnag|uatng)\b/g, "utang")
    .replace(/\b(yesterdy|yestarday|yesturday|yesteday)\b/g, "yesterday")
    .replace(/\b(tody|todya|2day)\b/g, "today")
    .replace(/\bgahapun\b/g, "gahapon")
    .replace(/\bkarun\b/g, "karon")
    .replace(/(?<=\b(?:stock|sales|halin|benta|gasto|kompra|utang|bayad|nangutang|kita|pila|unsa|kinsa|kumusta|na|pa|ba|man|lang|gyud|jud|ta|nato|natin|ninyo)\s+)\bron\b(?=\s*$)/g, "karon")
    .replace(/\b(nahibilin|nabilin)\b/g, "nahabilin")
    .replace(/\bnahabiling\b/g, "nahabilin nga")
    .replace(/\bkinadak\s*-\s*an(g)?\b/g, "pinakadako$1")
    .replace(/\bsupplyer\b/g, "supplier")
    .replace(/\bproduktong\b/g, "produkto")
    .replace(/\bpanindang\b/g, "paninda")
    .replace(/\b(pinaka)?maraming\b/g, "$1marami")
    .replace(/\bnagpa\s+utang\b/g, "nagpautang")
    .replace(/\bpaki\s*-\s*/g, "paki ")
    .replace(/\bsino\s*-\s*sino(ng)?\b/g, "sino sino$1")
    .replace(/\bsinong\b/g, "sino")
    .replace(/\b(ano|anu)\s*-\s*(ano|anu)(ng)?\b/g, "ano ano$3")
    .replace(/\b(anu|anung)\b/g, "ano")
    .replace(/\bthru\b/g, "through")
    .replace(/(?<=\b(?:naa|wala|dako|gamay|daghan|maayo|kusog)\s+)\bbag\b/g, "ba")
    .replace(/\bwa\b/g, "wala")
    .replace(/\bna\s+lag\b/g, "na lang")
    .replace(/\bhalina\b/g, "halin")
    .replace(/\bpinakadakog\b/g, "pinakadako")
    .replace(/\bpinakadakong\b/g, "pinakadako nga")
    .replace(/\bdakog\b/g, "dako")
    .replace(/\bgamayg\b/g, "gamay")
    .replace(/\bsiyay\b/g, "siya");
}

export function tokenize(text: string): string[] {
  return normalize(text).split(/\s+/).filter(Boolean);
}

export function languageOf(text: string): Language {
  const words = tokenize(text);
  const ceb = new Set([
    "pila", "unsa", "karon", "karong", "gahapon", "kinsa", "naay", "palihog", "kinatibuk",
    "gasto", "galastohan", "taho", "ginansya", "mahalin", "hapit", "mahurot", "nadawat", "kwarta",
    "sa", "atong", "nato", "among", "amoa", "tan-awa", "pinakadaghan", "daghan", "naa", "hurot", "asa", "dako", "unya", "diay", "angay", "kasagaran", "matag",
    "nahabilin", "bayronon", "nakompra", "gibayad", "diha", "suki"
  ]);
  const tl = new Set([
    "magkano", "ngayon", "ngayong", "kahapon", "ilan", "sino", "may", "ng", "gastos", "gastusin",
    "kabuuang", "tubo", "buod", "kumusta", "ipakita", "paninda", "tindahan", "atin", "natin",
    "amin", "namin", "mabenta", "pinakamabenta", "paubos", "meron", "alin", "malaki", "kumpara", "bawat", "nagbabayad"
  ]);
  const a = words.filter(w => ceb.has(w)).length;
  const b = words.filter(w => tl.has(w)).length;
  return a > b ? "ceb" : b > 0 ? "tl" : a > 0 ? "ceb" : "en";
}
