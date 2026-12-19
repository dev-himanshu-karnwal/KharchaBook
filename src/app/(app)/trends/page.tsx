import type { Metadata } from "next";
import Link from "next/link";
import { getCashFlowByMonth, getExpensesByCategory } from "@/actions/dashboard";
import { CashFlowChart } from "@/components/trends/cash-flow-chart";
import { PageHeader } from "@/components/v2/page-header";
import { Section } from "@/components/v2/section";
import { StateBlock } from "@/components/v2/state-block";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PAGE_META } from "@/lib/nav";
import {
  fillMonths,
  formatMonthLabel,
  parseTrendRange,
  TREND_RANGES,
  trendWindow,
} from "@/lib/trends";
import {
  cn,
  formatCurrency,
  getLastMonthRange,
  getMonthRange,
  toISODate,
} from "@/lib/utils";

export const metadata: Metadata = { title: "Trends" };

function StatTile({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <div className="surface-panel space-y-1 p-4">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className="font-heading text-xl font-semibold tabular-nums">{value}</p>
      {note && <p className="text-muted-foreground text-xs">{note}</p>}
    </div>
  );
}

function formatPercent(value: number | null): string {
  return value === null ? "—" : `${Math.round(value)}%`;
}

export default async function TrendsPage({
  searchParams,
}: {
  searchParams: Promise<{ months?: string }>;
}) {
  const meta = PAGE_META["/trends"];
  const range = parseTrendRange((await searchParams).months);
  const today = toISODate();
  const { start, end, keys } = trendWindow(today, range);
  const thisMonth = getMonthRange();
  const lastMonth = getLastMonthRange();

  const [flowRes, thisCatsRes, lastCatsRes] = await Promise.all([
    getCashFlowByMonth(start, end),
    getExpensesByCategory(thisMonth.start, thisMonth.end),
    getExpensesByCategory(lastMonth.start, lastMonth.end),
  ]);

  const header = (
    <PageHeader
      title={meta.title}
      subtitle={meta.subtitle}
      className="mb-0"
      actions={
        <nav
          aria-label="Time range"
          className="bg-muted inline-flex gap-1 rounded-lg p-1"
        >
          {TREND_RANGES.map((r) => (
            <Link
              key={r}
              href={`/trends?months=${r}`}
              aria-current={r === range ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1 text-sm font-medium transition-colors",
                r === range
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {r} months
            </Link>
          ))}
        </nav>
      }
    />
  );

  if (!flowRes.success) {
    return (
      <div className="space-y-6">
        {header}
        <div className="surface-panel">
          <StateBlock
            kind="error"
            title="Trends unavailable"
            description={flowRes.error}
          />
        </div>
      </div>
    );
  }

  const months = fillMonths(keys, flowRes.data);
  // Averages use completed months only, so a half-finished month doesn't drag them down.
  const completed = months.slice(0, -1).filter((m) => m.transactionCount > 0);
  const avg = (pick: (m: (typeof months)[number]) => number) =>
    completed.length
      ? completed.reduce((sum, m) => sum + pick(m), 0) / completed.length
      : null;
  const avgIncome = avg((m) => m.income);
  const avgExpense = avg((m) => m.expense);
  const totalIncome = completed.reduce((s, m) => s + m.income, 0);
  const totalNet = completed.reduce((s, m) => s + m.net, 0);
  const savingsRate = totalIncome > 0 ? (totalNet / totalIncome) * 100 : null;

  const current = months[months.length - 1];
  const previous = months[months.length - 2];
  const expenseChange =
    previous && previous.expense > 0
      ? ((current.expense - previous.expense) / previous.expense) * 100
      : null;

  // Category movers: this month so far vs all of last month.
  const lastByCat = new Map(
    (lastCatsRes.success ? lastCatsRes.data : []).map((c) => [c.categoryId, c])
  );
  const movers = new Map<
    string,
    { name: string; color: string; now: number; before: number }
  >();
  for (const c of thisCatsRes.success ? thisCatsRes.data : []) {
    movers.set(c.categoryId, {
      name: c.categoryName,
      color: c.color,
      now: c.amount,
      before: lastByCat.get(c.categoryId)?.amount ?? 0,
    });
  }
  for (const c of lastByCat.values()) {
    if (!movers.has(c.categoryId)) {
      movers.set(c.categoryId, {
        name: c.categoryName,
        color: c.color,
        now: 0,
        before: c.amount,
      });
    }
  }
  const topMovers = [...movers.values()]
    .sort((a, b) => Math.abs(b.now - b.before) - Math.abs(a.now - a.before))
    .slice(0, 8);

  const hasData = months.some((m) => m.transactionCount > 0);

  return (
    <div className="space-y-8">
      {header}

      {!hasData ? (
        <div className="surface-panel">
          <StateBlock
            kind="empty"
            title="No income or expenses yet"
            description={`Nothing recorded in the last ${range} months. Add transactions to see trends.`}
          />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile
              label="Average monthly income"
              value={avgIncome === null ? "—" : formatCurrency(avgIncome)}
              note={`${completed.length} completed month${completed.length === 1 ? "" : "s"}`}
            />
            <StatTile
              label="Average monthly spend"
              value={avgExpense === null ? "—" : formatCurrency(avgExpense)}
              note={`${completed.length} completed month${completed.length === 1 ? "" : "s"}`}
            />
            <StatTile
              label="Savings rate"
              value={formatPercent(savingsRate)}
              note="Share of income kept"
            />
            <StatTile
              label="Spent this month"
              value={formatCurrency(current.expense)}
              note={
                expenseChange === null
                  ? "No spending last month to compare"
                  : `${expenseChange >= 0 ? "+" : "−"}${Math.abs(Math.round(expenseChange))}% vs all of last month`
              }
            />
          </div>

          <Section
            title="Income vs expense"
            description="Hover a month for exact figures"
            bare
          >
            <div className="surface-panel p-4">
              <CashFlowChart months={months} />
            </div>
          </Section>

          {topMovers.length > 0 && (
            <Section
              title="Biggest category changes"
              description={`${formatMonthLabel(thisMonth.start, true)} so far vs all of ${formatMonthLabel(lastMonth.start, true)}`}
              bare
            >
              {/* One shared grid so every row's columns line up. */}
              <div className="surface-panel divide-border/60 grid grid-cols-[minmax(0,1fr)_auto_auto] divide-y p-1">
                {topMovers.map((m) => {
                  const diff = m.now - m.before;
                  return (
                    <div
                      key={m.name}
                      className="col-span-3 grid grid-cols-subgrid items-center gap-x-4 px-3 py-2.5 text-sm"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: m.color }}
                          aria-hidden
                        />
                        <span className="truncate font-medium">{m.name}</span>
                      </span>
                      <span className="text-muted-foreground text-right text-xs tabular-nums">
                        {formatCurrency(m.before)} → {formatCurrency(m.now)}
                      </span>
                      <span className="text-right font-medium tabular-nums">
                        {diff > 0 ? "+" : diff < 0 ? "−" : ""}
                        {formatCurrency(Math.abs(diff))}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Section>
          )}

          <Section
            title="Month by month"
            description="Every value in the chart"
            bare
          >
            <div className="surface-panel overflow-x-auto p-1">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Month</TableHead>
                    <TableHead className="text-right">Income</TableHead>
                    <TableHead className="text-right">Expense</TableHead>
                    <TableHead className="text-right">Net</TableHead>
                    <TableHead className="text-right">Saved</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[...months].reverse().map((m) => (
                    <TableRow key={m.month}>
                      <TableCell className="font-medium">
                        {formatMonthLabel(m.month, true)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatCurrency(m.income)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatCurrency(m.expense)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "text-right font-medium tabular-nums",
                          m.net < 0 && "text-[var(--expense)]"
                        )}
                      >
                        {formatCurrency(m.net)}
                      </TableCell>
                      <TableCell className="text-muted-foreground text-right tabular-nums">
                        {formatPercent(m.savingsRate)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Section>
        </>
      )}
    </div>
  );
}
