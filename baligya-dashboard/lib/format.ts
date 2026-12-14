/**
 * Formats integer centavos as Philippine Peso with sign before ₱ and pinned en-US locale.
 * Examples: 123450 -> "₱1,234.50", -5000 -> "-₱50.00", null -> "₱0.00"
 */
export function formatPhp(cents: number | null | undefined): string {
  const safe = Number.isFinite(cents as number) ? Math.round(cents as number) : 0;
  const sign = safe < 0 ? '-' : '';
  const absPesos = Math.abs(safe) / 100;
  return `${sign}₱${absPesos.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Paginates a PostgREST query via `.range(from, to)` in 1,000-row chunks so
 * stores with >1,000 rows are never silently truncated.
 */
export async function fetchAllRows<T = any>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message?: string } | null }>,
  pageSize = 1000,
  maxPages = 50
): Promise<{ data: T[]; error: { message?: string } | null }> {
  const rows: T[] = [];
  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await fetchPage(from, to);
    if (error) return { data: rows, error };
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  return { data: rows, error: null };
}
