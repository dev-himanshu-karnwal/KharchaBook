"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CreditCard,
  Pencil,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { CreditCardForm } from "./credit-card-form";
import { PayBillForm, type PayBillInput } from "./pay-bill-form";
import {
  createCreditCard,
  toggleAccountActive,
  updateCreditCard,
} from "@/actions/accounts";
import { createTransaction } from "@/actions/transactions";
import {
  computeCreditCardMetrics,
  formatUtilization,
  getCreditCardWarnings,
} from "@/lib/credit-card";
import { describeBillStatus, type CardBill } from "@/lib/credit-card-cycle";
import { formatCurrency, formatDate, formatDateShort, cn } from "@/lib/utils";
import type { Account, CreateCreditCardInput } from "@/lib/types";
import { toast } from "sonner";
import { runAction } from "@/lib/run-action";
import { PageHeader } from "@/components/v2/page-header";
import { StatusPill, type StatusTone } from "@/components/v2/status-pill";
import { MoneyAmount } from "@/components/v2/money-amount";
import { PAGE_META } from "@/lib/nav";
import { useTransactionDialog } from "@/components/providers/transaction-dialog-provider";

const STATUS_TONE: Record<CardBill["status"], StatusTone> = {
  no_dues: "neutral",
  paid: "success",
  due: "info",
  due_soon: "warning",
  overdue: "danger",
};

const STATUS_ICON = {
  no_dues: CheckCircle2,
  paid: CheckCircle2,
  due: Clock,
  due_soon: Clock,
  overdue: AlertTriangle,
} as const;

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-money text-right font-medium">{children}</span>
    </div>
  );
}

function BillPanel({ bill }: { bill: CardBill }) {
  const Icon = STATUS_ICON[bill.status];
  return (
    <div className="bg-muted/50 mt-4 space-y-2 rounded-lg p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold tracking-wide uppercase">
          Last bill · {formatDateShort(bill.billGeneratedOn)}
        </p>
        <StatusPill tone={STATUS_TONE[bill.status]}>
          <Icon className="mr-1 inline h-3 w-3" aria-hidden />
          {describeBillStatus(bill)}
        </StatusPill>
      </div>
      <p className="text-muted-foreground text-xs">
        Spends {formatDateShort(bill.billPeriodStart)} –{" "}
        {formatDateShort(bill.billPeriodEnd)}
      </p>
      <Row label="Bill amount">{formatCurrency(bill.billAmount)}</Row>
      {bill.paidSinceBill > 0 && (
        <Row label="Paid since">{formatCurrency(bill.paidSinceBill)}</Row>
      )}
      {bill.billAmount > 0 && (
        <Row label="Still due">{formatCurrency(bill.remainingDue)}</Row>
      )}
      {bill.dueDate && <Row label="Due date">{formatDate(bill.dueDate)}</Row>}

      <div className="border-border/60 mt-2 space-y-2 border-t pt-2">
        <p className="text-muted-foreground text-xs">
          Current cycle {formatDateShort(bill.cycleStart)} –{" "}
          {formatDateShort(bill.cycleEnd)} · next bill{" "}
          {formatDateShort(bill.nextBillDate)}
        </p>
        <Row label="Unbilled spends">
          {formatCurrency(bill.unbilledCharges)}
        </Row>
      </div>
    </div>
  );
}

export function CreditCardsClient({
  accounts,
  payFromAccounts,
  bills,
  billsError,
}: {
  accounts: Account[];
  payFromAccounts: Account[];
  bills: Record<string, CardBill>;
  billsError: string | null;
}) {
  const router = useRouter();
  const { invalidate } = useTransactionDialog();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [paying, setPaying] = useState<Account | null>(null);

  async function handleCreate(data: CreateCreditCardInput) {
    setLoading(true);
    const result = await runAction(() => createCreditCard(data));
    setLoading(false);

    if (result.success) {
      toast.success("Credit card added");
      setOpen(false);
      invalidate();
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  async function handleUpdate(data: CreateCreditCardInput) {
    if (!editing) return;
    setLoading(true);
    const balanceChanged = data.balance !== Number(editing.balance);
    const result = await runAction(() =>
      updateCreditCard(editing.id, {
        name: data.name,
        color: data.color,
        credit_limit: data.credit_limit,
        payment_due_day: data.payment_due_day,
        statement_day: data.statement_day,
        card_last4: data.card_last4,
        balance: balanceChanged ? data.balance : undefined,
      })
    );
    setLoading(false);

    if (result.success) {
      toast.success("Credit card updated");
      setEditing(null);
      invalidate();
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  async function handlePay(input: PayBillInput) {
    if (!paying) return;
    setLoading(true);
    const result = await runAction(() =>
      createTransaction({
        type: "transfer",
        account_id: input.fromAccountId,
        transfer_to_account_id: paying.id,
        amount: input.amount,
        date: input.date,
        category_id: null,
        description: `${paying.name} bill payment`,
      })
    );
    setLoading(false);

    if (result.success) {
      toast.success("Payment recorded");
      setPaying(null);
      invalidate();
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  async function handleToggle(id: string, isActive: boolean) {
    const result = await runAction(() => toggleAccountActive(id, !isActive));
    if (result.success) {
      toast.success(
        isActive ? "Credit card deactivated" : "Credit card activated"
      );
      invalidate();
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  const meta = PAGE_META["/credit-cards"];

  return (
    <div className="space-y-6">
      <PageHeader
        title={meta.title}
        subtitle={meta.subtitle}
        className="mb-0"
        actions={
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger render={<Button size="sm" />}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add credit card
            </DialogTrigger>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Add credit card</DialogTitle>
              </DialogHeader>
              <CreditCardForm
                onSubmit={handleCreate}
                onCancel={() => setOpen(false)}
                loading={loading}
              />
            </DialogContent>
          </Dialog>
        }
      />

      <p className="text-muted-foreground text-sm">
        {accounts.length} credit card{accounts.length !== 1 ? "s" : ""} ·
        Outstanding is liability, not spendable cash
      </p>

      {billsError && (
        <p className="text-sm text-[var(--expense)]" role="alert">
          Couldn’t work out bills: {billsError}
        </p>
      )}

      {accounts.length === 0 ? (
        <EmptyState
          icon={CreditCard}
          title="No credit cards yet"
          description="Add a credit card to track outstanding balance, bills, and payment due dates."
          action={
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add credit card
            </Button>
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {accounts.map((account) => {
            const metrics = computeCreditCardMetrics(account);
            const warnings = getCreditCardWarnings(account);
            const utilizationLabel = formatUtilization(
              metrics?.utilizationPercent ?? null
            );
            const bill = bills[account.id];

            return (
              <div
                key={account.id}
                className={cn(
                  "surface-panel flex flex-col p-4 transition-opacity",
                  !account.is_active && "opacity-55"
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: account.color ?? "#0f766e",
                        }}
                        aria-hidden
                      />
                      <p className="truncate font-medium">{account.name}</p>
                    </div>
                    {account.card_last4 && (
                      <p className="text-muted-foreground mt-0.5 font-mono text-xs">
                        •••• {account.card_last4}
                      </p>
                    )}
                    {!account.is_active && (
                      <div className="mt-2">
                        <StatusPill tone="neutral">Inactive</StatusPill>
                      </div>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setEditing(account)}
                    aria-label={`Edit ${account.name}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                </div>

                <div className="mt-4 space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Outstanding</span>
                    <MoneyAmount
                      amount={metrics?.outstanding ?? 0}
                      size="sm"
                      tone="expense"
                    />
                  </div>
                  <Row label="Available">
                    {metrics?.availableCredit != null
                      ? formatCurrency(metrics.availableCredit)
                      : "—"}
                  </Row>
                  <Row label="Limit">
                    {account.credit_limit !== null
                      ? formatCurrency(account.credit_limit)
                      : "—"}
                  </Row>
                  {utilizationLabel && (
                    <Row label="Utilization">{utilizationLabel}</Row>
                  )}
                </div>

                {warnings.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {warnings.map((warning) => (
                      <StatusPill
                        key={warning.level}
                        tone={
                          warning.level === "over_limit" ? "danger" : "warning"
                        }
                      >
                        {warning.message}
                      </StatusPill>
                    ))}
                  </div>
                )}

                {bill ? (
                  <BillPanel bill={bill} />
                ) : (
                  account.statement_day === null && (
                    <button
                      type="button"
                      onClick={() => setEditing(account)}
                      className="text-muted-foreground hover:text-foreground mt-4 text-left text-xs underline-offset-4 hover:underline"
                    >
                      Set a bill generation day to track bills and due dates
                    </button>
                  )
                )}

                <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground text-xs"
                    onClick={() => handleToggle(account.id, account.is_active)}
                  >
                    {account.is_active ? "Deactivate" : "Activate"}
                  </Button>
                  {account.is_active && Number(account.balance) > 0 && (
                    <Button
                      size="sm"
                      variant={
                        bill && bill.remainingDue > 0 ? "default" : "outline"
                      }
                      onClick={() => setPaying(account)}
                    >
                      Pay bill
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog
        open={!!editing}
        onOpenChange={(next) => !next && setEditing(null)}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit credit card</DialogTitle>
          </DialogHeader>
          {editing && (
            <CreditCardForm
              key={editing.id}
              card={editing}
              onSubmit={handleUpdate}
              onCancel={() => setEditing(null)}
              loading={loading}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!paying}
        onOpenChange={(next) => !next && !loading && setPaying(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Pay {paying?.name}</DialogTitle>
            <DialogDescription>
              Recorded as a transfer, so it reduces outstanding without counting
              as an expense.
            </DialogDescription>
          </DialogHeader>
          {paying && (
            <PayBillForm
              key={paying.id}
              card={paying}
              payFromAccounts={payFromAccounts}
              suggestedAmount={bills[paying.id]?.remainingDue ?? 0}
              onSubmit={handlePay}
              onCancel={() => setPaying(null)}
              loading={loading}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
