"use client";

import { useEffect, useRef, useState } from "react";
import { formatCurrency } from "@/lib/utils";
import {
  formatCompactInr,
  formatMonthLabel,
  niceTicks,
  type TrendMonth,
} from "@/lib/trends";

const HEIGHT = 240;
const PAD = { top: 12, right: 8, bottom: 28, left: 44 };
const MAX_BAR = 24;
const PAIR_GAP = 2;

/** Column top with a 4px rounded data-end, square at the baseline. */
function columnPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0) return "";
  const r = Math.min(4, w / 2, h);
  return [
    `M${x},${y + h}`,
    `V${y + r}`,
    `Q${x},${y} ${x + r},${y}`,
    `H${x + w - r}`,
    `Q${x + w},${y} ${x + w},${y + r}`,
    `V${y + h}`,
    "Z",
  ].join(" ");
}

export function CashFlowChart({ months }: { months: TrendMonth[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.max(280, Math.round(entry.contentRect.width)))
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const maxValue = Math.max(0, ...months.flatMap((m) => [m.income, m.expense]));
  const ticks = niceTicks(maxValue);
  const top = ticks[ticks.length - 1] || 1;

  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const band = plotW / Math.max(1, months.length);
  const barW = Math.max(3, Math.min(MAX_BAR, (band * 0.6 - PAIR_GAP) / 2));
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  // Thin out x labels on narrow screens so they never collide.
  const labelEvery = Math.ceil(
    months.length / Math.max(1, Math.floor(plotW / 44))
  );

  const hovered = hover !== null ? months[hover] : null;
  const tooltipLeft =
    hover !== null
      ? Math.min(Math.max(PAD.left + band * hover + band / 2, 90), width - 90)
      : 0;

  return (
    <div className="space-y-3">
      <div
        className="text-muted-foreground flex items-center gap-4 text-xs"
        aria-hidden
      >
        <span className="flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-sm"
            style={{ background: "var(--series-income)" }}
          />
          Income
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-sm"
            style={{ background: "var(--series-expense)" }}
          />
          Expense
        </span>
      </div>

      <div ref={ref} className="relative overflow-hidden">
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label="Monthly income and expense. The table below lists every value."
          onMouseLeave={() => setHover(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(t)}
                y2={y(t)}
                stroke="var(--border)"
                strokeWidth={1}
              />
              <text
                x={PAD.left - 8}
                y={y(t)}
                dy="0.32em"
                textAnchor="end"
                className="fill-muted-foreground text-[10px] tabular-nums"
              >
                {formatCompactInr(t)}
              </text>
            </g>
          ))}

          {months.map((m, i) => {
            const cx = PAD.left + band * i + band / 2;
            const incomeX = cx - barW - PAIR_GAP / 2;
            const expenseX = cx + PAIR_GAP / 2;
            return (
              <g key={m.month}>
                {hover === i && (
                  <rect
                    x={PAD.left + band * i}
                    y={PAD.top}
                    width={band}
                    height={plotH}
                    fill="var(--muted)"
                    opacity={0.6}
                  />
                )}
                <path
                  d={columnPath(incomeX, y(m.income), barW, y(0) - y(m.income))}
                  fill="var(--series-income)"
                />
                <path
                  d={columnPath(
                    expenseX,
                    y(m.expense),
                    barW,
                    y(0) - y(m.expense)
                  )}
                  fill="var(--series-expense)"
                />
                {i % labelEvery === 0 && (
                  <text
                    x={cx}
                    y={HEIGHT - 8}
                    textAnchor="middle"
                    className="fill-muted-foreground text-[10px]"
                  >
                    {formatMonthLabel(
                      m.month,
                      m.month.endsWith("-01-01") || i === 0
                    )}
                  </text>
                )}
                {/* Hit target: the whole month band, taller than the bars. */}
                <rect
                  x={PAD.left + band * i}
                  y={PAD.top}
                  width={band}
                  height={plotH + PAD.bottom}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onTouchStart={() => setHover(i)}
                />
              </g>
            );
          })}

          <line
            x1={PAD.left}
            x2={width - PAD.right}
            y1={y(0)}
            y2={y(0)}
            stroke="var(--muted-foreground)"
            strokeOpacity={0.4}
            strokeWidth={1}
          />
        </svg>

        {hovered && (
          <div
            className="bg-popover text-popover-foreground pointer-events-none absolute top-0 z-10 w-44 -translate-x-1/2 rounded-lg border px-3 py-2 text-xs shadow-md"
            style={{ left: tooltipLeft }}
            role="status"
          >
            <p className="mb-1 font-semibold">
              {formatMonthLabel(hovered.month, true)}
            </p>
            <div className="space-y-0.5 tabular-nums">
              <p className="flex justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-sm"
                    style={{ background: "var(--series-income)" }}
                  />
                  Income
                </span>
                {formatCurrency(hovered.income)}
              </p>
              <p className="flex justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-sm"
                    style={{ background: "var(--series-expense)" }}
                  />
                  Expense
                </span>
                {formatCurrency(hovered.expense)}
              </p>
              <p className="text-muted-foreground flex justify-between gap-2 border-t pt-0.5">
                <span>Net</span>
                {formatCurrency(hovered.net)}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
