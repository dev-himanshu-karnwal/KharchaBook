import { test } from "node:test";
import assert from "node:assert/strict";
import { fillMonths, niceTicks, trendWindow } from "../trends.ts";
import { fetchAllRows } from "../fetch-all.ts";

test("trendWindow spans whole months and crosses years", () => {
  const w = trendWindow("2026-02-14", 3);
  assert.deepEqual(w.keys, ["2025-12-01", "2026-01-01", "2026-02-01"]);
  assert.equal(w.start, "2025-12-01");
  assert.equal(w.end, "2026-02-28");
});

test("fillMonths zero-fills gaps and computes savings rate", () => {
  const rows = fillMonths(
    ["2026-01-01", "2026-02-01"],
    [{ month: "2026-02-01", income: 1000, expense: 250, transactionCount: 3 }]
  );
  assert.equal(rows[0].income, 0);
  assert.equal(rows[0].savingsRate, null);
  assert.equal(rows[1].net, 750);
  assert.equal(rows[1].savingsRate, 75);
});

test("niceTicks covers the max with clean steps", () => {
  assert.deepEqual(niceTicks(0), [0]);
  const ticks = niceTicks(43_000);
  assert.equal(ticks[0], 0);
  assert.ok(ticks[ticks.length - 1] >= 43_000);
  assert.deepEqual(ticks, [0, 20_000, 40_000, 60_000]);
});

test("fetchAllRows pages past the response cap", async () => {
  const all = Array.from({ length: 2345 }, (_, i) => i);
  const calls: [number, number][] = [];
  const { data, error } = await fetchAllRows<number>(async (from, to) => {
    calls.push([from, to]);
    return { data: all.slice(from, to + 1), error: null };
  });
  assert.equal(error, null);
  assert.equal(data.length, 2345);
  assert.deepEqual(calls, [
    [0, 999],
    [1000, 1999],
    [2000, 2999],
  ]);
});

test("fetchAllRows stops on error", async () => {
  const { data, error } = await fetchAllRows<number>(async (from) =>
    from === 0
      ? { data: Array(1000).fill(1), error: null }
      : { data: null, error: { message: "boom" } }
  );
  assert.equal(data.length, 1000);
  assert.equal(error?.message, "boom");
});
