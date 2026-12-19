import type { Metadata } from "next";
import { getBudgets } from "@/actions/budgets";
import { BudgetsClient } from "@/components/budgets/budgets-client";
import { createClient } from "@/utils/supabase/server";
import type { Category } from "@/lib/types";

export const metadata: Metadata = { title: "Budgets" };

export default async function BudgetsPage() {
  const supabase = await createClient();
  const [result, categoriesRes] = await Promise.all([
    getBudgets(),
    supabase
      .from("categories")
      .select("*")
      .eq("type", "expense")
      .order("sort_order"),
  ]);
  if (!result.success) throw new Error(result.error);

  return (
    <BudgetsClient
      initialBudgets={result.data}
      categories={(categoriesRes.data ?? []) as Category[]}
    />
  );
}
