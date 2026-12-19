"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { AccountForm } from "./account-form";
import {
  createAccount,
  deleteAccount,
  toggleAccountActive,
  updateAccount,
} from "@/actions/accounts";
import { cn } from "@/lib/utils";
import type { Account, CreateAccountInput } from "@/lib/types";
import { toast } from "sonner";
import { runAction } from "@/lib/run-action";
import { PageHeader } from "@/components/v2/page-header";
import { StatusPill } from "@/components/v2/status-pill";
import { PAGE_META } from "@/lib/nav";
import { MoneyAmount } from "@/components/v2/money-amount";

const TYPE_LABELS: Record<string, string> = {
  bank: "Bank",
  cash: "Cash",
  wallet: "Wallet",
};

export function AccountsClient({ accounts }: { accounts: Account[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);
  const meta = PAGE_META["/accounts"];

  async function handleUpdate(data: CreateAccountInput) {
    if (!editing) return;
    setLoading(true);
    const balanceChanged = data.balance !== Number(editing.balance);
    const result = await runAction(() =>
      updateAccount(editing.id, {
        name: data.name,
        type: data.type as "bank" | "cash" | "wallet",
        color: data.color,
        balance: balanceChanged ? data.balance : undefined,
      })
    );
    setLoading(false);

    if (result.success) {
      toast.success("Account updated");
      setEditing(null);
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    setLoading(true);
    const result = await runAction(() => deleteAccount(deleting.id));
    setLoading(false);

    if (result.success) {
      toast.success("Account deleted");
      setDeleting(null);
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  async function handleCreate(data: CreateAccountInput) {
    setLoading(true);
    const result = await runAction(() => createAccount(data));
    setLoading(false);

    if (result.success) {
      toast.success("Account created");
      setOpen(false);
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  async function handleToggle(id: string, isActive: boolean) {
    const result = await runAction(() => toggleAccountActive(id, !isActive));
    if (result.success) {
      toast.success(isActive ? "Account deactivated" : "Account activated");
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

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
              Add account
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Add account</DialogTitle>
              </DialogHeader>
              <AccountForm
                onSubmit={handleCreate}
                onCancel={() => setOpen(false)}
                loading={loading}
              />
            </DialogContent>
          </Dialog>
        }
      />

      <p className="text-muted-foreground text-sm">
        {accounts.length} account{accounts.length !== 1 ? "s" : ""} · Credit
        cards are managed separately
      </p>

      {accounts.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="No accounts yet"
          description="Add your first bank account, cash, or wallet to start tracking balances."
          action={
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add account
            </Button>
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {accounts.map((account) => (
            <div
              key={account.id}
              className={cn(
                "surface-panel p-4 transition-opacity",
                !account.is_active && "opacity-55"
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: account.color ?? "#0f766e" }}
                    aria-hidden
                  />
                  <div className="min-w-0">
                    <p className="truncate font-medium">{account.name}</p>
                    <p className="text-muted-foreground text-xs">
                      {TYPE_LABELS[account.type] ?? account.type}
                    </p>
                  </div>
                </div>
                {!account.is_active && (
                  <StatusPill tone="neutral">Inactive</StatusPill>
                )}
              </div>
              <div className="mt-4 flex items-end justify-between gap-2">
                <MoneyAmount amount={Number(account.balance)} size="lg" />
                <div className="flex items-center gap-0.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground text-xs"
                    onClick={() => handleToggle(account.id, account.is_active)}
                  >
                    {account.is_active ? "Deactivate" : "Activate"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setEditing(account)}
                    aria-label={`Edit ${account.name}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setDeleting(account)}
                    aria-label={`Delete ${account.name}`}
                  >
                    <Trash2 className="text-destructive h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog
        open={!!editing}
        onOpenChange={(next) => !next && setEditing(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit account</DialogTitle>
          </DialogHeader>
          {editing && (
            <AccountForm
              key={editing.id}
              account={editing}
              onSubmit={handleUpdate}
              onCancel={() => setEditing(null)}
              loading={loading}
            />
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(next) => !next && setDeleting(null)}
        title={`Delete ${deleting?.name ?? "account"}?`}
        description="Only accounts with no transactions or loans can be deleted. Otherwise, deactivate it to hide it."
        confirmLabel="Delete"
        onConfirm={handleDelete}
        loading={loading}
      />
    </div>
  );
}
