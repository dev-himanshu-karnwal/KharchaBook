"use server";

import { getActionContext } from "@/utils/supabase/server";
import {
  dbErrorMessage,
  isUuid,
  oneOf,
  validateAmount,
  validateDate,
  validateOptionalText,
} from "@/lib/validation";
import type {
  ActionResult,
  CreateTransactionInput,
  Transaction,
  UpdateTransactionInput,
} from "@/lib/types";

const TXN_TYPES = ["income", "expense", "transfer"] as const;

function validateTransactionInput(
  data: CreateTransactionInput
):
  | { ok: true; params: Record<string, unknown> }
  | { ok: false; error: string } {
  if (!data || typeof data !== "object") {
    return { ok: false, error: "Invalid transaction" };
  }
  if (!oneOf(data.type, TXN_TYPES)) {
    return { ok: false, error: "Invalid transaction type" };
  }
  if (!isUuid(data.account_id)) {
    return { ok: false, error: "Choose an account" };
  }

  const amount = validateAmount(data.amount);
  if (!amount.ok) return amount;
  const date = validateDate(data.date);
  if (!date.ok) return date;
  const description = validateOptionalText(data.description);
  if (!description.ok) return description;

  let categoryId: string | null = null;
  let transferTo: string | null = null;

  if (data.type === "transfer") {
    if (!isUuid(data.transfer_to_account_id)) {
      return { ok: false, error: "Choose an account to transfer to" };
    }
    if (data.transfer_to_account_id === data.account_id) {
      return { ok: false, error: "Transfer accounts must be different" };
    }
    transferTo = data.transfer_to_account_id;
  } else if (data.category_id != null) {
    if (!isUuid(data.category_id)) {
      return { ok: false, error: "Invalid category" };
    }
    categoryId = data.category_id;
  }

  return {
    ok: true,
    params: {
      p_account_id: data.account_id,
      p_category_id: categoryId,
      p_type: data.type,
      p_amount: amount.value,
      p_description: description.value,
      p_date: date.value,
      p_transfer_to_account_id: transferTo,
    },
  };
}

export async function createTransaction(
  data: CreateTransactionInput
): Promise<ActionResult<Transaction>> {
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };

  const input = validateTransactionInput(data);
  if (!input.ok) return { success: false, error: input.error };

  // One database function: insert + balance updates commit together.
  const { data: txn, error } = await ctx.supabase.rpc(
    "create_transaction",
    input.params
  );
  if (error) return { success: false, error: dbErrorMessage(error) };

  return { success: true, data: txn as Transaction };
}

export async function updateTransaction(
  id: string,
  data: UpdateTransactionInput
): Promise<ActionResult<Transaction>> {
  if (!isUuid(id)) return { success: false, error: "Transaction not found" };

  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };

  const input = validateTransactionInput(data);
  if (!input.ok) return { success: false, error: input.error };

  const { data: txn, error } = await ctx.supabase.rpc("update_transaction", {
    p_id: id,
    ...input.params,
  });
  if (error) return { success: false, error: dbErrorMessage(error) };

  return { success: true, data: txn as Transaction };
}

export async function deleteTransaction(id: string): Promise<ActionResult> {
  if (!isUuid(id)) return { success: false, error: "Transaction not found" };

  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };

  const { error } = await ctx.supabase.rpc("delete_transaction", { p_id: id });
  if (error) return { success: false, error: dbErrorMessage(error) };

  return { success: true, data: undefined };
}
