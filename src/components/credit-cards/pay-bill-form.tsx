"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatCurrency, toISODate } from "@/lib/utils";
import type { Account } from "@/lib/types";

export interface PayBillInput {
  fromAccountId: string;
  amount: number;
  date: string;
}

/** Records a card payment as a transfer from a bank/cash/wallet account. */
export function PayBillForm({
  card,
  payFromAccounts,
  suggestedAmount,
  onSubmit,
  onCancel,
  loading,
}: {
  card: Account;
  payFromAccounts: Account[];
  suggestedAmount: number;
  onSubmit: (input: PayBillInput) => Promise<void>;
  onCancel: () => void;
  loading?: boolean;
}) {
  const [fromAccountId, setFromAccountId] = useState(
    payFromAccounts[0]?.id ?? ""
  );
  const [amount, setAmount] = useState(
    suggestedAmount > 0 ? String(suggestedAmount) : ""
  );
  const [date, setDate] = useState(toISODate());
  const from = payFromAccounts.find((a) => a.id === fromAccountId);
  const outstanding = Number(card.balance);
  const parsed = parseFloat(amount);
  const tooMuch = !isNaN(parsed) && parsed > outstanding;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!fromAccountId || isNaN(parsed) || parsed <= 0 || tooMuch) return;
    await onSubmit({ fromAccountId, amount: parsed, date });
  }

  if (payFromAccounts.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        Add a bank, cash or wallet account first to pay from.
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label>Pay from</Label>
        <Select
          value={fromAccountId}
          onValueChange={(v) => v && setFromAccountId(v)}
        >
          <SelectTrigger className="w-full">
            <SelectValue>{from?.name ?? "Choose account"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {payFromAccounts.map((a) => (
              <SelectItem key={a.id} value={a.id}>
                {a.name} · {formatCurrency(Number(a.balance))}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="payAmount">Amount</Label>
        <Input
          id="payAmount"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
          autoFocus
          aria-invalid={tooMuch}
        />
        <div className="flex flex-wrap gap-1.5">
          {suggestedAmount > 0 && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => setAmount(String(suggestedAmount))}
            >
              Bill due {formatCurrency(suggestedAmount)}
            </Button>
          )}
          {outstanding > 0 && outstanding !== suggestedAmount && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => setAmount(String(outstanding))}
            >
              Full outstanding {formatCurrency(outstanding)}
            </Button>
          )}
        </div>
        {tooMuch && (
          <p className="text-xs text-[var(--expense)]">
            More than the card’s outstanding of {formatCurrency(outstanding)}.
          </p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="payDate">Date</Label>
        <Input
          id="payDate"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          required
        />
      </div>
      <div className="flex gap-2 pt-2">
        <Button
          type="button"
          variant="outline"
          className="flex-1"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          className="flex-1"
          disabled={loading || !amount || tooMuch}
        >
          {loading && <Loader2 className="animate-spin" aria-hidden />}
          {loading ? "Saving…" : "Record payment"}
        </Button>
      </div>
    </form>
  );
}
