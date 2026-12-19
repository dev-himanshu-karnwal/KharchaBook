"use server";

import { createClient } from "@/utils/supabase/server";
import { dbErrorMessage, isIsoDate } from "@/lib/validation";
import type { ActionResult, Category } from "@/lib/types";

export interface CategoryExpense {
  categoryId: string;
  categoryName: string;
  color: string;
  amount: number;
}

export interface MonthCashFlow {
  /** First day of the month, YYYY-MM-01 */
  month: string;
  income: number;
  expense: number;
  transactionCount: number;
}

/** Expense totals per category, grouped in the database. */
export async function getExpensesByCategory(
  start: string,
  end: string
): Promise<ActionResult<CategoryExpense[]>> {
  if (!isIsoDate(start) || !isIsoDate(end)) {
    return { success: false, error: "Invalid date range" };
  }

  const supabase = await createClient();
  const [totalsRes, categoriesRes] = await Promise.all([
    supabase.rpc("get_category_totals", { p_start: start, p_end: end }),
    supabase.from("categories").select("id, name, color").eq("type", "expense"),
  ]);

  if (totalsRes.error) {
    return { success: false, error: dbErrorMessage(totalsRes.error) };
  }

  const categories = new Map(
    (
      (categoriesRes.data ?? []) as Pick<Category, "id" | "name" | "color">[]
    ).map((c) => [c.id, c])
  );

  const rows = (
    (totalsRes.data ?? []) as {
      category_id: string | null;
      type: string;
      amount: number | string;
    }[]
  ).filter((row) => row.type === "expense");

  const result = rows
    .map((row) => {
      const category = row.category_id
        ? categories.get(row.category_id)
        : undefined;
      return {
        categoryId: row.category_id ?? "uncategorized",
        categoryName: category?.name ?? "Uncategorized",
        color: category?.color ?? "#888888",
        amount: Number(row.amount),
      };
    })
    .sort((a, b) => b.amount - a.amount);

  return { success: true, data: result };
}

/** Income and expense per calendar month (months with no activity omitted). */
export async function getCashFlowByMonth(
  start: string,
  end: string
): Promise<ActionResult<MonthCashFlow[]>> {
  if (!isIsoDate(start) || !isIsoDate(end)) {
    return { success: false, error: "Invalid date range" };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_cash_flow_by_month", {
    p_start: start,
    p_end: end,
  });
  if (error) return { success: false, error: dbErrorMessage(error) };

  return {
    success: true,
    data: (
      (data ?? []) as {
        month: string;
        income: number | string;
        expense: number | string;
        transaction_count: number | string;
      }[]
    ).map((row) => ({
      month: row.month.slice(0, 10),
      income: Number(row.income),
      expense: Number(row.expense),
      transactionCount: Number(row.transaction_count),
    })),
  };
}
