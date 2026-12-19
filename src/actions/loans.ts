"use server";

import { getActionContext } from "@/utils/supabase/server";
import { fetchAllRows } from "@/lib/fetch-all";
import { summarizeLoans } from "@/lib/loan-summary";
import {
  dbErrorMessage,
  isUuid,
  MAX_NAME,
  oneOf,
  validateAmount,
  validateDate,
  validateOptionalText,
  validateRequiredText,
} from "@/lib/validation";
import type {
  ActionResult,
  CreateLoanInput,
  CreateRepaymentInput,
  LoanRepayment,
  LoanSummary,
  PersonalLoan,
} from "@/lib/types";

const LOAN_SELECT =
  "*, account:accounts(id, name, color, type, nature), repayments:loan_repayments(*, account:accounts(id, name, color, type, nature))";

function enrichLoan(loan: Record<string, unknown>): PersonalLoan {
  const repayments = (loan.repayments ?? []) as LoanRepayment[];
  const repaid = repayments.reduce((sum, r) => sum + Number(r.amount), 0);
  const rawOutstanding = Number(loan.amount) - repaid;
  const isWrittenOff = Boolean(loan.is_written_off ?? false);

  return {
    ...(loan as unknown as PersonalLoan),
    amount: Number(loan.amount),
    is_written_off: isWrittenOff,
    written_off_amount: loan.written_off_amount
      ? Number(loan.written_off_amount)
      : null,
    repayments: repayments.map((r) => ({ ...r, amount: Number(r.amount) })),
    repaid_amount: repaid,
    outstanding_amount: isWrittenOff ? 0 : Math.max(0, rawOutstanding),
  };
}

export async function getLoans(): Promise<ActionResult<PersonalLoan[]>> {
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };

  const { data, error } = await fetchAllRows<Record<string, unknown>>(
    (from, to) =>
      ctx.supabase
        .from("personal_loans")
        .select(LOAN_SELECT)
        .order("date", { ascending: false })
        .order("id")
        .range(from, to)
  );

  if (error) return { success: false, error: dbErrorMessage(error) };
  return { success: true, data: data.map((loan) => enrichLoan(loan)) };
}

export async function getLoanSummary(): Promise<ActionResult<LoanSummary>> {
  const result = await getLoans();
  if (!result.success) return result;

  return { success: true, data: summarizeLoans(result.data) };
}

export async function createLoan(
  data: CreateLoanInput
): Promise<ActionResult<PersonalLoan>> {
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };

  if (!isUuid(data?.account_id)) {
    return { success: false, error: "Choose an account" };
  }
  if (!oneOf(data.direction, ["lent", "borrowed"] as const)) {
    return { success: false, error: "Invalid loan direction" };
  }
  const person = validateRequiredText(
    data.person_name,
    "Person name",
    MAX_NAME
  );
  if (!person.ok) return { success: false, error: person.error };
  const amount = validateAmount(data.amount);
  if (!amount.ok) return { success: false, error: amount.error };
  const date = validateDate(data.date);
  if (!date.ok) return { success: false, error: date.error };
  const description = validateOptionalText(data.description);
  if (!description.ok) return { success: false, error: description.error };

  // Insert + balance change happen in one database transaction.
  const { data: loan, error } = await ctx.supabase.rpc("create_loan", {
    p_account_id: data.account_id,
    p_person_name: person.value,
    p_direction: data.direction,
    p_amount: amount.value,
    p_date: date.value,
    p_description: description.value,
  });

  if (error) return { success: false, error: dbErrorMessage(error) };

  return {
    success: true,
    data: enrichLoan({ ...(loan as Record<string, unknown>), repayments: [] }),
  };
}

export async function createRepayment(
  data: CreateRepaymentInput
): Promise<ActionResult<LoanRepayment>> {
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };

  if (!isUuid(data?.loan_id))
    return { success: false, error: "Loan not found" };
  if (!isUuid(data.account_id)) {
    return { success: false, error: "Choose an account" };
  }
  const amount = validateAmount(data.amount);
  if (!amount.ok) return { success: false, error: amount.error };
  const date = validateDate(data.date);
  if (!date.ok) return { success: false, error: date.error };
  const description = validateOptionalText(data.description);
  if (!description.ok) return { success: false, error: description.error };

  const { data: repayment, error } = await ctx.supabase.rpc(
    "create_repayment",
    {
      p_loan_id: data.loan_id,
      p_account_id: data.account_id,
      p_amount: amount.value,
      p_date: date.value,
      p_description: description.value,
    }
  );

  if (error) return { success: false, error: dbErrorMessage(error) };

  const row = repayment as LoanRepayment;
  return { success: true, data: { ...row, amount: Number(row.amount) } };
}

export async function deleteLoan(id: string): Promise<ActionResult> {
  if (!isUuid(id)) return { success: false, error: "Loan not found" };
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };

  // Reverses every repayment and the loan itself, then deletes — atomically.
  const { error } = await ctx.supabase.rpc("delete_loan", { p_id: id });
  if (error) return { success: false, error: dbErrorMessage(error) };

  return { success: true, data: undefined };
}

export async function deleteRepayment(id: string): Promise<ActionResult> {
  if (!isUuid(id)) return { success: false, error: "Repayment not found" };
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };

  const { error } = await ctx.supabase.rpc("delete_repayment", { p_id: id });
  if (error) return { success: false, error: dbErrorMessage(error) };

  return { success: true, data: undefined };
}

export async function writeOffLoan(
  id: string
): Promise<ActionResult<PersonalLoan>> {
  if (!isUuid(id)) return { success: false, error: "Loan not found" };
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };
  const { supabase } = ctx;

  const { data: loan, error: loanErr } = await supabase
    .from("personal_loans")
    .select("*, repayments:loan_repayments(amount)")
    .eq("id", id)
    .single();

  if (loanErr || !loan) return { success: false, error: "Loan not found" };
  if (loan.is_written_off) {
    return { success: false, error: "Loan is already written off" };
  }

  const repaid = (loan.repayments ?? []).reduce(
    (sum: number, r: { amount: number }) => sum + Number(r.amount),
    0
  );
  const outstanding = Number(loan.amount) - repaid;

  if (outstanding <= 0) {
    return { success: false, error: "Nothing left to write off" };
  }

  // Write-off only closes the receivable/payable — no cash movement.
  // Borrowed: keep net cash (amount - repaid). Lent: keep net cash (-amount + repaid).
  const { data: updated, error } = await supabase
    .from("personal_loans")
    .update({
      is_written_off: true,
      written_off_at: new Date().toISOString(),
      written_off_amount: outstanding,
    })
    .eq("id", id)
    .select(LOAN_SELECT)
    .single();

  if (error) return { success: false, error: dbErrorMessage(error) };

  return { success: true, data: enrichLoan(updated) };
}

export async function undoWriteOffLoan(
  id: string
): Promise<ActionResult<PersonalLoan>> {
  if (!isUuid(id)) return { success: false, error: "Loan not found" };
  const ctx = await getActionContext();
  if ("error" in ctx) return { success: false, error: ctx.error };
  const { supabase } = ctx;

  const { data: loan, error: loanErr } = await supabase
    .from("personal_loans")
    .select("is_written_off")
    .eq("id", id)
    .single();

  if (loanErr || !loan) return { success: false, error: "Loan not found" };
  if (!loan.is_written_off) {
    return { success: false, error: "Loan is not written off" };
  }

  const { data: updated, error } = await supabase
    .from("personal_loans")
    .update({
      is_written_off: false,
      written_off_at: null,
      written_off_amount: null,
    })
    .eq("id", id)
    .select(LOAN_SELECT)
    .single();

  if (error) return { success: false, error: dbErrorMessage(error) };

  return { success: true, data: enrichLoan(updated) };
}
