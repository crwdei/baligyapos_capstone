import { normalize } from "./normalize";
import type { Entity } from "./types";

type Match = { kind: "exact"; entity: Entity } | { kind: "ambiguous"; candidates: Entity[] } | { kind: "missing" };

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

export function resolveEntity(rows: Entity[], query: string): Match {
  const q = normalize(query);
  if (!q) return { kind: "missing" };
  const trimmedQuery = query.trim().toLowerCase();
  const exact = rows.filter(r => normalize(r.name) === q || (r.barcode && r.barcode.trim().toLowerCase() === trimmedQuery));
  if (exact.length === 1) return { kind: "exact", entity: exact[0] };
  if (exact.length > 1) return { kind: "ambiguous", candidates: exact };
  const tokens = q.split(/[\s-]+/).filter(Boolean);
  const partial = rows.filter(r => tokens.every(t => normalize(r.name).split(/[\s-]+/).includes(t)));
  if (partial.length) return { kind: "ambiguous", candidates: partial };
  // Fuzzy spelling needs confirmation. Never rewrite numeric variants/barcodes.
  const fuzzy = q.length >= 5 && !/\d/.test(q) ? rows.filter(r => !/\d/.test(r.name) && Math.abs(normalize(r.name).length - q.length) <= 2 && distance(normalize(r.name), q) <= (q.length > 9 ? 2 : 1)) : [];
  return fuzzy.length ? { kind: "ambiguous", candidates: fuzzy } : { kind: "missing" };
}
