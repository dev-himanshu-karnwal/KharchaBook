import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { getLoans } from "@/actions/loans";
import { TransactionList } from "@/components/transactions/transaction-list";
import { fetchAllRows } from "@/lib/fetch-all";
import { TRANSACTION_SELECT } from "@/lib/queries";
import type { Account, Category, Transaction } from "@/lib/types";

export const metadata: Metadata = { title: "Activity" };

export default async function TransactionsPage() {
  const supabase = await createClient();

  // Paged past Supabase's 1,000-row response cap so older entries never
  // silently drop off the ledger.
  const [transactionsRes, accountsRes, categoriesRes, loansRes] =
    await Promise.all([
      fetchAllRows<Transaction>((from, to) =>
        supabase
          .from("transactions")
          .select(TRANSACTION_SELECT)
          .order("date", { ascending: false })
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to)
          .returns<Transaction[]>()
      ),
      supabase.from("accounts").select("*").order("name"),
      supabase.from("categories").select("*").order("sort_order"),
      getLoans(),
    ]);

  const error =
    transactionsRes.error ?? accountsRes.error ?? categoriesRes.error;
  if (error) throw new Error(error.message);

  return (
    <TransactionList
      transactions={transactionsRes.data}
      loans={loansRes.success ? loansRes.data : []}
      accounts={(accountsRes.data ?? []) as Account[]}
      categories={(categoriesRes.data ?? []) as Category[]}
    />
  );
}
