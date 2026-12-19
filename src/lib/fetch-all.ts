/**
 * Supabase (PostgREST) caps every response at 1,000 rows by default and
 * truncates silently. Use this for any list that can grow past that: it pages
 * with `.range()` until a short page comes back.
 *
 * The query must have a stable, unique ordering (end with `.order("id")`),
 * otherwise rows can repeat or go missing between pages.
 */
export const PAGE_SIZE = 1000;

type PageResult<T> = PromiseLike<{
  data: T[] | null;
  error: { message: string } | null;
}>;

export async function fetchAllRows<T>(
  buildPage: (from: number, to: number) => PageResult<T>,
  pageSize = PAGE_SIZE
): Promise<{ data: T[]; error: { message: string } | null }> {
  const rows: T[] = [];

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await buildPage(from, from + pageSize - 1);
    if (error) return { data: rows, error };

    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) break;
  }

  return { data: rows, error: null };
}
