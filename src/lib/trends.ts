import type { MonthCashFlow } from "@/actions/dashboard";

export const TREND_RANGES = [6, 12, 24] as const;
export type TrendRange = (typeof TREND_RANGES)[number];

export function parseTrendRange(value: string | undefined): TrendRange {
  const n = Number(value);
  return (TREND_RANGES as readonly number[]).includes(n)
    ? (n as TrendRange)
    : 12;
}

function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

/** First and last day of the `months`-month window ending with `today`'s month. */
export function trendWindow(
  today: string,
  months: number
): { start: string; end: string; keys: string[] } {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const index = year * 12 + (month - 1) - i;
    keys.push(monthKey(Math.floor(index / 12), (index % 12) + 1));
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    start: keys[0],
    end: `${today.slice(0, 7)}-${String(lastDay).padStart(2, "0")}`,
    keys,
  };
}

export interface TrendMonth extends MonthCashFlow {
  net: number;
  /** Share of income kept; null when there was no income. */
  savingsRate: number | null;
}

/** One row per month in the window, zero-filled where nothing happened. */
export function fillMonths(
  keys: string[],
  rows: MonthCashFlow[]
): TrendMonth[] {
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  return keys.map((month) => {
    const row = byMonth.get(month) ?? {
      month,
      income: 0,
      expense: 0,
      transactionCount: 0,
    };
    const net = row.income - row.expense;
    return {
      ...row,
      net,
      savingsRate: row.income > 0 ? (net / row.income) * 100 : null,
    };
  });
}

export function formatMonthLabel(month: string, withYear = false): string {
  return new Intl.DateTimeFormat("en-IN", {
    month: "short",
    ...(withYear ? { year: "2-digit" } : {}),
    timeZone: "UTC",
  }).format(new Date(`${month}T00:00:00Z`));
}

/** Round an axis maximum up to a clean 1/2/2.5/5 × 10^n step count. */
export function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0];
  const rough = max / count;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? 10 * pow;
  const ticks: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(v);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

export function formatCompactInr(value: number): string {
  return new Intl.NumberFormat("en-IN", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}
