import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { getCardBills } from "@/actions/cards";
import type { Account } from "@/lib/types";
import { CreditCardsClient } from "@/components/credit-cards/credit-cards-client";

export const metadata: Metadata = { title: "Credit cards" };

export default async function CreditCardsPage() {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("accounts")
    .select("*")
    .order("is_active", { ascending: false })
    .order("name");
  if (error) throw new Error(error.message);

  const accounts = (data ?? []) as Account[];
  const cards = accounts.filter((a) => a.type === "credit_card");
  const payFrom = accounts.filter(
    (a) => a.type !== "credit_card" && a.is_active
  );
  const billsRes = await getCardBills(cards);

  return (
    <CreditCardsClient
      accounts={cards}
      payFromAccounts={payFrom}
      bills={billsRes.success ? billsRes.data : {}}
      billsError={billsRes.success ? null : billsRes.error}
    />
  );
}
