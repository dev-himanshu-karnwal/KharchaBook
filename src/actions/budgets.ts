"use server";

import { getActionContext, type ServerSupabase } from "@/utils/supabase/server";
import {
  enrichBudgetWithStatus,
  getMonthDateRange,
  generateMonthlyBudgetName,
  isDateInBudgetRange,
  resolveCreateBudgetInput,
  validateUpdateBudgetInput,
} from "@/lib/expense-budget";
import { toISODate } from "@/lib/utils";
import { dbErrorMessage, isUuid, isIsoDate } from "@/lib/validation";
import type {
  ActionResult,
  BudgetWithStatus,
  Category,
  CreateBudgetInput,
  ExpenseBudget,
  UpdateBudgetInput,
} from "@/lib/types";

type BudgetRow = ExpenseBudget & { spent: number | string };

/** A budget's category must be one of the user's (or system) expense categories. */
async function validateBudgetCategory(
  supabase: ServerSupabase,
  categoryId: string | null | undefined
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (categoryId === null || categoryId === undefined) return { ok: true };
  if (!isUuid(categoryId)) return { ok: false, error: "Invalid category" };

  const { data, error } = await supabase
    .from("categories")
    .select("type")
    .eq("id", categoryId)
    .maybeSingle();

  if (error) return { ok: false, error: dbErrorMessage(error) };
  if (!data) return { ok: false, error: "Category not found" };
  if (data.type !== "expense") {
    return { ok: false, error: "Budgets can only track expense categories" };
  }
  return { ok: true };
}

export async function getBudgets(): Promise<ActionResult<BudgetWithStatus[]>> {
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };

  // Spent is summed in the database, so it's right however many
  // transactions the period holds.
  const [budgetsRes, categoriesRes] = await Promise.all([
    ctx.supabase.rpc("get_budgets_with_spent"),
    ctx.supabase
      .from("categories")
      .select("id, name, color")
      .eq("type", "expense"),
  ]);

  if (budgetsRes.error) {
    return { success: false, error: dbErrorMessage(budgetsRes.error) };
  }

  const categories = new Map(
    (
      (categoriesRes.data ?? []) as Pick<Category, "id" | "name" | "color">[]
    ).map((c) => [c.id, c])
  );

  const budgets = ((budgetsRes.data ?? []) as BudgetRow[]).map((row) => {
    const { spent, ...budget } = row;
    return enrichBudgetWithStatus(
      { ...budget, category_id: budget.category_id ?? null },
      Number(spent),
      undefined,
      budget.category_id ? (categories.get(budget.category_id) ?? null) : null
    );
  });

  return { success: true, data: budgets };
}

export async function getActiveBudgets(): Promise<
  ActionResult<BudgetWithStatus[]>
> {
  const result = await getBudgets();
  if (!result.success) return result;

  const active = result.data.filter((b) => b.lifecycle === "active");
  return { success: true, data: active };
}

export async function getBudgetsForDate(
  date: string
): Promise<ActionResult<BudgetWithStatus[]>> {
  if (!isIsoDate(date)) return { success: false, error: "Invalid date" };
  const result = await getBudgets();
  if (!result.success) return result;

  const matching = result.data.filter((b) =>
    isDateInBudgetRange(date, b.start_date, b.end_date)
  );
  return { success: true, data: matching };
}

export async function createBudget(
  input: CreateBudgetInput
): Promise<ActionResult<ExpenseBudget>> {
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };
  const { supabase } = ctx;

  const resolved = resolveCreateBudgetInput(input);
  if (!resolved.ok) return { success: false, error: resolved.error };

  const category = await validateBudgetCategory(supabase, input.category_id);
  if (!category.ok) return { success: false, error: category.error };

  const { data, error } = await supabase
    .from("expense_budgets")
    .insert({
      user_id: ctx.userId,
      ...resolved.data,
      category_id: input.category_id ?? null,
    })
    .select()
    .single();

  if (error) return { success: false, error: dbErrorMessage(error) };

  return { success: true, data: data as ExpenseBudget };
}

export async function updateBudget(
  id: string,
  input: UpdateBudgetInput
): Promise<ActionResult<ExpenseBudget>> {
  if (!isUuid(id)) return { success: false, error: "Budget not found" };
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };
  const { supabase } = ctx;

  const { data: existing, error: fetchError } = await supabase
    .from("expense_budgets")
    .select("*")
    .eq("id", id)
    .single();

  if (fetchError || !existing) {
    return { success: false, error: "Budget not found" };
  }

  const budget = existing as ExpenseBudget;
  const validation = validateUpdateBudgetInput(input, budget.period_type);
  if (!validation.ok) return { success: false, error: validation.error };

  const updates: Record<string, unknown> = {};

  if (input.amount !== undefined) updates.amount = input.amount;
  if (input.category_id !== undefined) {
    const category = await validateBudgetCategory(supabase, input.category_id);
    if (!category.ok) return { success: false, error: category.error };
    updates.category_id = input.category_id;
  }
  if (input.name !== undefined) updates.name = input.name.trim();

  if (budget.period_type === "monthly" && input.month && input.year) {
    const { start, end } = getMonthDateRange(input.year, input.month);
    updates.start_date = start;
    updates.end_date = end;
    if (input.name === undefined) {
      updates.name = generateMonthlyBudgetName(input.year, input.month);
    }
  } else if (budget.period_type === "custom") {
    if (input.start_date !== undefined) updates.start_date = input.start_date;
    if (input.end_date !== undefined) updates.end_date = input.end_date;
  }

  if (
    updates.start_date &&
    updates.end_date &&
    (updates.end_date as string) < (updates.start_date as string)
  ) {
    return { success: false, error: "End date must be on or after start date" };
  }

  const { data, error } = await supabase
    .from("expense_budgets")
    .update(updates)
    .eq("id", id)
    .select()
    .single();

  if (error) return { success: false, error: dbErrorMessage(error) };

  return { success: true, data: data as ExpenseBudget };
}

export async function deleteBudget(id: string): Promise<ActionResult> {
  if (!isUuid(id)) return { success: false, error: "Budget not found" };
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };

  const { error } = await ctx.supabase
    .from("expense_budgets")
    .delete()
    .eq("id", id);

  if (error) return { success: false, error: dbErrorMessage(error) };

  return { success: true, data: undefined };
}

export async function getCurrentMonthParts(): Promise<{
  month: number;
  year: number;
}> {
  const today = toISODate();
  return {
    year: Number(today.slice(0, 4)),
    month: Number(today.slice(5, 7)),
  };
}
