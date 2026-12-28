import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { getLoans } from "@/actions/loans";
import { summarizeLoans } from "@/lib/loan-summary";
import { LoansClient } from "@/components/loans/loans-client";
import type { Account } from "@/lib/types";

export const metadata: Metadata = { title: "Loans" };

export default async function LoansPage() {
  const supabase = await createClient();

  const [accountsRes, loansRes] = await Promise.all([
    supabase.from("accounts").select("*").eq("is_active", true).order("name"),
    getLoans(),
  ]);

  if (accountsRes.error) throw new Error(accountsRes.error.message);
  if (!loansRes.success) throw new Error(loansRes.error);

  const accounts = (accountsRes.data ?? []) as Account[];

  return (
    <LoansClient
      loans={loansRes.data}
      accounts={accounts}
      summary={summarizeLoans(loansRes.data)}
    />
  );
}
