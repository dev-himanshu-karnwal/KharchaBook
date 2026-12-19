"use server";

import { createClient } from "@/utils/supabase/server";
import {
  computeCardBill,
  getBillDates,
  type CardBill,
  type CardLedgerEntry,
  type CardLedgerKind,
} from "@/lib/credit-card-cycle";
import { toISODate } from "@/lib/utils";
import { dbErrorMessage } from "@/lib/validation";
import type { Account, ActionResult } from "@/lib/types";

/**
 * Latest bill + current cycle for each credit card that has a bill
 * generation day. One ledger query covers every card.
 */
export async function getCardBills(
  cards: Pick<
    Account,
    "id" | "type" | "balance" | "statement_day" | "payment_due_day"
  >[]
): Promise<ActionResult<Record<string, CardBill>>> {
  const today = toISODate();
  const withCycle = cards.filter(
    (card) => card.type === "credit_card" && card.statement_day !== null
  );
  if (withCycle.length === 0) return { success: true, data: {} };

  const since = withCycle
    .map((card) => getBillDates(card.statement_day!, today).last)
    .sort()[0];

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_card_ledger", {
    p_since: since,
  });
  if (error) return { success: false, error: dbErrorMessage(error) };

  const byCard = new Map<string, CardLedgerEntry[]>();
  for (const row of (data ?? []) as {
    account_id: string;
    entry_date: string;
    kind: CardLedgerKind;
    delta: number | string;
  }[]) {
    const list = byCard.get(row.account_id) ?? [];
    list.push({
      date: row.entry_date.slice(0, 10),
      kind: row.kind,
      delta: Number(row.delta),
    });
    byCard.set(row.account_id, list);
  }

  const bills: Record<string, CardBill> = {};
  for (const card of withCycle) {
    const bill = computeCardBill(
      {
        balance: Number(card.balance),
        statement_day: card.statement_day,
        payment_due_day: card.payment_due_day,
      },
      byCard.get(card.id) ?? [],
      today
    );
    if (bill) bills[card.id] = bill;
  }

  return { success: true, data: bills };
}
