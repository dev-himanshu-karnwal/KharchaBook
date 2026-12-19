"use server";

import { getActionContext } from "@/utils/supabase/server";
import { validateCreditCardInput } from "@/lib/credit-card";
import {
  dbErrorMessage,
  isUuid,
  oneOf,
  validateBalance,
  validateColor,
  validateDayOfMonth,
  validateRequiredText,
} from "@/lib/validation";
import type {
  Account,
  ActionResult,
  CreateAccountInput,
  CreateCreditCardInput,
  UpdateAccountInput,
  UpdateCreditCardInput,
} from "@/lib/types";

const ASSET_TYPES = ["bank", "cash", "wallet"] as const;

function validateCardFields(data: {
  credit_limit?: number | null;
  payment_due_day?: number | null;
  statement_day?: number | null;
  card_last4?: string | null;
}): { ok: true } | { ok: false; error: string } {
  if (
    data.credit_limit !== undefined &&
    data.credit_limit !== null &&
    (typeof data.credit_limit !== "number" ||
      !Number.isFinite(data.credit_limit))
  ) {
    return { ok: false, error: "Credit limit is invalid" };
  }
  const due = validateDayOfMonth(data.payment_due_day, "Payment due day");
  if (!due.ok) return due;
  const statement = validateDayOfMonth(
    data.statement_day,
    "Bill generation day"
  );
  if (!statement.ok) return statement;
  if (
    data.card_last4 !== undefined &&
    data.card_last4 !== null &&
    (typeof data.card_last4 !== "string" || !/^\d{4}$/.test(data.card_last4))
  ) {
    return { ok: false, error: "Card last 4 digits must be exactly 4 numbers" };
  }
  return { ok: true };
}

export async function createAccount(
  data: CreateAccountInput
): Promise<ActionResult<Account>> {
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };

  if (!oneOf(data?.type, ASSET_TYPES)) {
    return {
      success: false,
      error: "Use the Credit Cards page to add a credit card",
    };
  }
  const name = validateRequiredText(data.name, "Account name");
  if (!name.ok) return { success: false, error: name.error };
  const balance = validateBalance(data.balance, "Opening balance");
  if (!balance.ok) return { success: false, error: balance.error };
  const color = validateColor(data.color);
  if (!color.ok) return { success: false, error: color.error };

  const { data: account, error } = await ctx.supabase
    .from("accounts")
    .insert({
      user_id: ctx.userId,
      name: name.value,
      type: data.type,
      nature: "asset",
      balance: balance.value,
      color: color.value,
    })
    .select()
    .single();

  if (error) return { success: false, error: dbErrorMessage(error) };
  return { success: true, data: account as Account };
}

export async function createCreditCard(
  data: CreateCreditCardInput
): Promise<ActionResult<Account>> {
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };

  const name = validateRequiredText(data?.name, "Card name");
  if (!name.ok) return { success: false, error: name.error };
  const balance = validateBalance(data.balance, "Outstanding");
  if (!balance.ok) return { success: false, error: balance.error };
  const color = validateColor(data.color);
  if (!color.ok) return { success: false, error: color.error };
  const fields = validateCardFields(data);
  if (!fields.ok) return { success: false, error: fields.error };

  const validation = validateCreditCardInput({
    ...data,
    balance: balance.value,
  });
  if (!validation.ok) return { success: false, error: validation.error };

  const { data: account, error } = await ctx.supabase
    .from("accounts")
    .insert({
      user_id: ctx.userId,
      name: name.value,
      type: "credit_card",
      nature: "liability",
      balance: balance.value,
      color: color.value,
      credit_limit: data.credit_limit,
      payment_due_day: data.payment_due_day,
      statement_day: data.statement_day,
      card_last4: data.card_last4,
    })
    .select()
    .single();

  if (error) return { success: false, error: dbErrorMessage(error) };
  return { success: true, data: account as Account };
}

/**
 * Edit a bank / cash / wallet account. `balance`, when given, sets the current
 * balance directly — a correction, not a transaction — in one row update.
 */
export async function updateAccount(
  id: string,
  data: UpdateAccountInput
): Promise<ActionResult> {
  if (!isUuid(id)) return { success: false, error: "Account not found" };
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };

  if (!oneOf(data?.type, ASSET_TYPES)) {
    return {
      success: false,
      error: "Credit cards must be updated from the Credit Cards page",
    };
  }
  const name = validateRequiredText(data.name, "Account name");
  if (!name.ok) return { success: false, error: name.error };
  const color = validateColor(data.color);
  if (!color.ok) return { success: false, error: color.error };

  const updates: Record<string, unknown> = {
    name: name.value,
    type: data.type,
    color: color.value,
  };
  if (data.balance !== undefined) {
    const balance = validateBalance(data.balance);
    if (!balance.ok) return { success: false, error: balance.error };
    updates.balance = balance.value;
  }

  const { data: rows, error } = await ctx.supabase
    .from("accounts")
    .update(updates)
    .eq("id", id)
    .eq("nature", "asset")
    .select("id");

  if (error) return { success: false, error: dbErrorMessage(error) };
  if (!rows?.length) return { success: false, error: "Account not found" };
  return { success: true, data: undefined };
}

export async function updateCreditCard(
  id: string,
  data: UpdateCreditCardInput
): Promise<ActionResult> {
  if (!isUuid(id)) return { success: false, error: "Credit card not found" };
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };
  const { supabase } = ctx;

  const fields = validateCardFields(data ?? {});
  if (!fields.ok) return { success: false, error: fields.error };

  const { data: existing, error: fetchError } = await supabase
    .from("accounts")
    .select("*")
    .eq("id", id)
    .single();

  if (fetchError || !existing) {
    return { success: false, error: "Credit card not found" };
  }
  if (existing.type !== "credit_card") {
    return { success: false, error: "Account is not a credit card" };
  }

  const updates: Record<string, unknown> = {};
  if (data.name !== undefined) {
    const name = validateRequiredText(data.name, "Card name");
    if (!name.ok) return { success: false, error: name.error };
    updates.name = name.value;
  }
  if (data.color !== undefined) {
    const color = validateColor(data.color);
    if (!color.ok) return { success: false, error: color.error };
    updates.color = color.value;
  }
  if (data.balance !== undefined) {
    const balance = validateBalance(data.balance, "Outstanding");
    if (!balance.ok) return { success: false, error: balance.error };
    updates.balance = balance.value;
  }
  for (const key of [
    "credit_limit",
    "payment_due_day",
    "statement_day",
    "card_last4",
  ] as const) {
    if (data[key] !== undefined) updates[key] = data[key];
  }

  const pick = <K extends keyof typeof existing>(key: K) =>
    key in updates ? updates[key as string] : existing[key];
  const merged = {
    credit_limit: pick("credit_limit") as number | null,
    payment_due_day: pick("payment_due_day") as number | null,
    statement_day: pick("statement_day") as number | null,
    card_last4: pick("card_last4") as string | null,
    balance: Number(pick("balance")),
  };

  const validation = validateCreditCardInput(merged);
  if (!validation.ok) return { success: false, error: validation.error };

  const { error } = await supabase
    .from("accounts")
    .update(updates)
    .eq("id", id);
  if (error) return { success: false, error: dbErrorMessage(error) };

  return { success: true, data: undefined };
}

export async function deleteAccount(id: string): Promise<ActionResult> {
  if (!isUuid(id)) return { success: false, error: "Account not found" };
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };
  const { supabase } = ctx;

  const [txns, transfersIn, loans, repayments] = await Promise.all([
    supabase
      .from("transactions")
      .select("id", { count: "exact", head: true })
      .eq("account_id", id),
    supabase
      .from("transactions")
      .select("id", { count: "exact", head: true })
      .eq("transfer_to_account_id", id),
    supabase
      .from("personal_loans")
      .select("id", { count: "exact", head: true })
      .eq("account_id", id),
    supabase
      .from("loan_repayments")
      .select("id", { count: "exact", head: true })
      .eq("account_id", id),
  ]);

  const firstError =
    txns.error ?? transfersIn.error ?? loans.error ?? repayments.error;
  if (firstError) return { success: false, error: dbErrorMessage(firstError) };

  const inUse =
    (txns.count ?? 0) +
    (transfersIn.count ?? 0) +
    (loans.count ?? 0) +
    (repayments.count ?? 0);
  if (inUse > 0) {
    return {
      success: false,
      error:
        "This account has transactions or loans. Deactivate it instead of deleting.",
    };
  }

  const { error } = await supabase.from("accounts").delete().eq("id", id);
  if (error) return { success: false, error: dbErrorMessage(error) };

  return { success: true, data: undefined };
}

export async function toggleAccountActive(
  id: string,
  isActive: boolean
): Promise<ActionResult> {
  if (!isUuid(id) || typeof isActive !== "boolean") {
    return { success: false, error: "Account not found" };
  }
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };

  const { error } = await ctx.supabase
    .from("accounts")
    .update({ is_active: isActive })
    .eq("id", id);

  if (error) return { success: false, error: dbErrorMessage(error) };
  return { success: true, data: undefined };
}
