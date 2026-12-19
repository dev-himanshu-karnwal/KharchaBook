"use server";

import { createClient, getActionContext } from "@/utils/supabase/server";
import { fetchAllRows } from "@/lib/fetch-all";
import { TRANSACTION_SELECT } from "@/lib/queries";
import {
  dbErrorMessage,
  isIsoDate,
  isUuid,
  oneOf,
  validateColor,
  validateRequiredText,
} from "@/lib/validation";
import type {
  ActionResult,
  Category,
  CategoryType,
  Transaction,
} from "@/lib/types";

export interface CategoryStats {
  categoryId: string;
  categoryName: string;
  color: string;
  type: CategoryType;
  isSystem: boolean;
  amount: number;
  transactionCount: number;
  percentOfTypeTotal: number;
}

export interface CategoryStatsSummary {
  categories: CategoryStats[];
  expenseTotal: number;
  incomeTotal: number;
  transactionCount: number;
}

export async function getCategories(): Promise<ActionResult<Category[]>> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("categories")
    .select("*")
    .order("sort_order");

  if (error) return { success: false, error: dbErrorMessage(error) };
  return { success: true, data: (data ?? []) as Category[] };
}

export async function getCategoryStats(
  start: string,
  end: string,
  type: CategoryType | "all" = "all"
): Promise<ActionResult<CategoryStatsSummary>> {
  const supabase = await createClient();

  let categoriesQuery = supabase
    .from("categories")
    .select("*")
    .order("sort_order");
  if (type !== "all") {
    categoriesQuery = categoriesQuery.eq("type", type);
  }

  if (!isIsoDate(start) || !isIsoDate(end)) {
    return { success: false, error: "Invalid date range" };
  }

  // Totals are grouped in the database: no 1,000-row cap, tiny payload.
  const [categoriesRes, totalsRes] = await Promise.all([
    categoriesQuery,
    supabase.rpc("get_category_totals", { p_start: start, p_end: end }),
  ]);

  if (categoriesRes.error) {
    return { success: false, error: dbErrorMessage(categoriesRes.error) };
  }
  if (totalsRes.error) {
    return { success: false, error: dbErrorMessage(totalsRes.error) };
  }

  const categories = (categoriesRes.data ?? []) as Category[];
  const totals = (totalsRes.data ?? []) as {
    category_id: string | null;
    type: CategoryType;
    amount: number | string;
    transaction_count: number | string;
  }[];

  const aggregates = new Map<
    string,
    { amount: number; transactionCount: number; type: CategoryType }
  >();
  let expenseTotal = 0;
  let incomeTotal = 0;
  let transactionCount = 0;

  for (const row of totals) {
    if (type !== "all" && row.type !== type) continue;
    const amount = Number(row.amount);
    const count = Number(row.transaction_count);
    if (row.type === "expense") expenseTotal += amount;
    else incomeTotal += amount;
    transactionCount += count;

    const key = row.category_id ?? `uncategorized-${row.type}`;
    const existing = aggregates.get(key);
    if (existing) {
      existing.amount += amount;
      existing.transactionCount += count;
    } else {
      aggregates.set(key, { amount, transactionCount: count, type: row.type });
    }
  }

  const categoryStats: CategoryStats[] = categories.map((category) => {
    const stats = aggregates.get(category.id);
    const amount = stats?.amount ?? 0;
    const transactionCount = stats?.transactionCount ?? 0;
    const typeTotal = category.type === "expense" ? expenseTotal : incomeTotal;

    return {
      categoryId: category.id,
      categoryName: category.name,
      color: category.color ?? "#888888",
      type: category.type,
      isSystem: category.is_system,
      amount,
      transactionCount,
      percentOfTypeTotal: typeTotal > 0 ? (amount / typeTotal) * 100 : 0,
    };
  });

  for (const txnType of ["expense", "income"] as const) {
    const key = `uncategorized-${txnType}`;
    const uncategorized = aggregates.get(key);
    if (!uncategorized) continue;
    if (type !== "all" && type !== txnType) continue;

    const typeTotal = txnType === "expense" ? expenseTotal : incomeTotal;
    categoryStats.push({
      categoryId: key,
      categoryName: "Uncategorized",
      color: "#888888",
      type: txnType,
      isSystem: true,
      amount: uncategorized.amount,
      transactionCount: uncategorized.transactionCount,
      percentOfTypeTotal:
        typeTotal > 0 ? (uncategorized.amount / typeTotal) * 100 : 0,
    });
  }

  return {
    success: true,
    data: {
      categories: categoryStats,
      expenseTotal,
      incomeTotal,
      transactionCount,
    },
  };
}

export async function getCategoryTransactions(
  categoryId: string,
  start: string,
  end: string,
  type: CategoryType | "all" = "all"
): Promise<ActionResult<Transaction[]>> {
  if (!isIsoDate(start) || !isIsoDate(end)) {
    return { success: false, error: "Invalid date range" };
  }
  const uncategorized = /^uncategorized-(income|expense)$/.exec(categoryId);
  if (!uncategorized && !isUuid(categoryId)) {
    return { success: false, error: "Category not found" };
  }
  if (type !== "all" && !oneOf(type, ["income", "expense"] as const)) {
    return { success: false, error: "Invalid type" };
  }

  const supabase = await createClient();

  const { data, error } = await fetchAllRows<Transaction>((from, to) => {
    let query = supabase
      .from("transactions")
      .select(TRANSACTION_SELECT)
      .gte("date", start)
      .lte("date", end)
      .in("type", ["income", "expense"]);

    if (uncategorized) {
      query = query.is("category_id", null).eq("type", uncategorized[1]);
    } else {
      query = query.eq("category_id", categoryId);
    }
    if (type !== "all") query = query.eq("type", type);

    return query
      .order("date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to)
      .returns<Transaction[]>();
  });

  if (error) return { success: false, error: dbErrorMessage(error) };
  return { success: true, data };
}

export async function createCategory(
  name: string,
  type: CategoryType,
  color: string | null
): Promise<ActionResult<Category>> {
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };

  const validName = validateRequiredText(name, "Category name", 60);
  if (!validName.ok) return { success: false, error: validName.error };
  if (!oneOf(type, ["income", "expense"] as const)) {
    return { success: false, error: "Invalid category type" };
  }
  const validColor = validateColor(color);
  if (!validColor.ok) return { success: false, error: validColor.error };

  const { data: category, error } = await ctx.supabase
    .from("categories")
    .insert({
      user_id: ctx.userId,
      name: validName.value,
      type,
      color: validColor.value,
      is_system: false,
    })
    .select()
    .single();

  if (error) return { success: false, error: dbErrorMessage(error) };

  return { success: true, data: category as Category };
}

/**
 * IDs of categories referenced by at least one transaction or budget, across
 * all time — these can't be deleted. One grouped query instead of one per
 * category.
 */
export async function getUsedCustomCategoryIds(): Promise<
  ActionResult<string[]>
> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_used_category_ids");
  if (error) return { success: false, error: dbErrorMessage(error) };

  return {
    success: true,
    data: ((data ?? []) as { category_id: string }[]).map((r) => r.category_id),
  };
}

export async function deleteCategory(id: string): Promise<ActionResult> {
  if (!isUuid(id)) return { success: false, error: "Category not found" };
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };
  const { supabase } = ctx;

  const [txnRes, budgetRes] = await Promise.all([
    supabase.from("transactions").select("id").eq("category_id", id).limit(1),
    supabase
      .from("expense_budgets")
      .select("id")
      .eq("category_id", id)
      .limit(1),
  ]);
  const firstError = txnRes.error ?? budgetRes.error;
  if (firstError) return { success: false, error: dbErrorMessage(firstError) };

  if ((txnRes.data ?? []).length > 0) {
    return {
      success: false,
      error:
        "This category is used by existing transactions and can’t be deleted.",
    };
  }
  if ((budgetRes.data ?? []).length > 0) {
    return {
      success: false,
      error: "This category has a budget. Delete that budget first.",
    };
  }

  const { error } = await supabase.from("categories").delete().eq("id", id);
  if (error) return { success: false, error: dbErrorMessage(error) };

  return { success: true, data: undefined };
}
