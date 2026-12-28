"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  ChevronDown,
  HandCoins,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LoanForm } from "./loan-form";
import { RepaymentForm } from "./repayment-form";
import {
  createLoan,
  createRepayment,
  deleteLoan,
  deleteRepayment,
  writeOffLoan,
  undoWriteOffLoan,
} from "@/actions/loans";
import { formatCurrency, formatDate, cn } from "@/lib/utils";
import { loanWriteOffLabel } from "@/lib/activity-feed";
import type { Account, LoanSummary, PersonalLoan } from "@/lib/types";
import { toast } from "sonner";
import { runAction } from "@/lib/run-action";
import { PageHeader } from "@/components/v2/page-header";
import { MoneyAmount, type MoneyTone } from "@/components/v2/money-amount";
import { PAGE_META } from "@/lib/nav";

type DeleteTarget =
  | {
      type: "loan";
      id: string;
      name: string;
      direction: PersonalLoan["direction"];
    }
  | { type: "repayment"; id: string };

type WriteOffTarget = {
  id: string;
  name: string;
  direction: PersonalLoan["direction"];
  outstanding: number;
};

type LoanStatus = "active" | "written_off" | "settled";

function loanStatus(loan: PersonalLoan): LoanStatus {
  if (loan.is_written_off) return "written_off";
  return (loan.outstanding_amount ?? 0) > 0 ? "active" : "settled";
}

function SummaryTile({
  label,
  amount,
  tone,
  note,
  className,
}: {
  label: string;
  amount: number;
  tone: MoneyTone;
  note: string;
  className?: string;
}) {
  return (
    <div className={cn("surface-panel p-4", className)}>
      <p className="text-muted-foreground text-sm">{label}</p>
      <MoneyAmount
        amount={amount}
        size="lg"
        tone={amount > 0 ? tone : "muted"}
        className="mt-1 block text-lg sm:text-2xl"
      />
      <p className="text-muted-foreground mt-1 text-xs">{note}</p>
    </div>
  );
}

function LoanRow({
  loan,
  accounts,
  onRefresh,
  onDeleteLoan,
  onDeleteRepayment,
  onWriteOff,
  onUndoWriteOff,
}: {
  loan: PersonalLoan;
  accounts: Account[];
  onRefresh: () => void;
  onDeleteLoan: (loan: PersonalLoan) => void;
  onDeleteRepayment: (id: string) => void;
  onWriteOff: (loan: PersonalLoan) => void;
  onUndoWriteOff: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [repayOpen, setRepayOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const repaymentsId = useId();

  const status = loanStatus(loan);
  const lent = loan.direction === "lent";
  const amount = Number(loan.amount);
  const outstanding = loan.outstanding_amount ?? 0;
  const repaid = loan.repaid_amount ?? 0;
  const repaidPercent =
    amount > 0 ? Math.min(100, Math.max(0, (repaid / amount) * 100)) : 0;
  const repayments = [...(loan.repayments ?? [])].sort((a, b) =>
    b.date.localeCompare(a.date)
  );
  const DirectionIcon = lent ? ArrowUpRight : ArrowDownLeft;

  const headline =
    status === "active"
      ? outstanding
      : status === "written_off"
        ? (loan.written_off_amount ?? 0)
        : amount;
  const caption =
    status === "active"
      ? repaid > 0
        ? `left of ${formatCurrency(amount)}`
        : lent
          ? "to get back"
          : "to pay back"
      : status === "written_off"
        ? `written off of ${formatCurrency(amount)}`
        : "fully repaid";

  async function handleRepayment(data: Parameters<typeof createRepayment>[0]) {
    setLoading(true);
    const result = await runAction(() => createRepayment(data));
    setLoading(false);

    if (result.success) {
      toast.success("Repayment recorded");
      setRepayOpen(false);
      onRefresh();
    } else {
      toast.error(result.error);
    }
  }

  return (
    <li className="px-3 py-3 sm:px-4">
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
            status !== "active"
              ? "bg-muted text-muted-foreground"
              : lent
                ? "bg-[color-mix(in_oklch,var(--income)_14%,transparent)] text-[var(--income)]"
                : "bg-[color-mix(in_oklch,var(--warning)_16%,transparent)] text-[var(--warning)]"
          )}
          aria-hidden
        >
          <DirectionIcon className="h-4 w-4" />
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium break-words">
            <span className="text-muted-foreground font-normal">
              {lent ? "Lent to " : "Borrowed from "}
            </span>
            {loan.person_name}
          </p>
          <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed break-words">
            {[formatDate(loan.date), loan.account?.name, loan.description]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {repayments.length > 0 && (
            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              aria-expanded={expanded}
              aria-controls={repaymentsId}
              className="text-muted-foreground hover:text-foreground mt-1 inline-flex items-center gap-1 rounded text-xs font-medium transition-colors"
            >
              {repayments.length} repayment{repayments.length !== 1 ? "s" : ""}
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 transition-transform",
                  expanded && "rotate-180"
                )}
                aria-hidden
              />
            </button>
          )}
        </div>

        <div className="shrink-0 text-right">
          <MoneyAmount
            amount={headline}
            size="sm"
            tone={
              status === "active" ? (lent ? "income" : "warning") : "default"
            }
            className="block"
          />
          <p className="text-muted-foreground mt-0.5 max-w-28 text-xs sm:max-w-none">
            {caption}
          </p>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground -mr-1 shrink-0"
                aria-label={`More actions for ${loan.person_name}`}
              />
            }
          >
            <MoreHorizontal className="h-4 w-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {status === "active" && (
              <DropdownMenuItem onClick={() => onWriteOff(loan)}>
                <Ban />
                Write off
              </DropdownMenuItem>
            )}
            {status === "written_off" && (
              <DropdownMenuItem onClick={() => onUndoWriteOff(loan.id)}>
                <RotateCcw />
                Restore loan
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              variant="destructive"
              onClick={() => onDeleteLoan(loan)}
            >
              <Trash2 />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {status === "active" && (
        <div className="mt-3 flex items-center gap-3 pl-12">
          <div className="min-w-0 flex-1">
            <div
              className="bg-muted h-1.5 overflow-hidden rounded-full"
              role="progressbar"
              aria-label="Repaid"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(repaidPercent)}
            >
              <div
                className={cn(
                  "h-full rounded-full",
                  lent ? "bg-[var(--income)]" : "bg-[var(--warning)]"
                )}
                style={{ width: `${repaidPercent}%` }}
              />
            </div>
            <p className="text-muted-foreground mt-1 text-xs">
              {repaid > 0
                ? `${formatCurrency(repaid)} repaid`
                : "Nothing repaid yet"}
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setRepayOpen(true)}
          >
            Record repayment
          </Button>
          <Dialog open={repayOpen} onOpenChange={setRepayOpen}>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Record repayment</DialogTitle>
              </DialogHeader>
              <RepaymentForm
                loan={loan}
                accounts={accounts}
                onSubmit={handleRepayment}
                onCancel={() => setRepayOpen(false)}
                loading={loading}
              />
            </DialogContent>
          </Dialog>
        </div>
      )}

      {expanded && repayments.length > 0 && (
        <ul
          id={repaymentsId}
          className="border-border/60 mt-2 ml-12 space-y-0.5 border-l pl-3"
        >
          {repayments.map((r) => (
            <li
              key={r.id}
              className="flex items-center justify-between gap-3 text-sm"
            >
              <span className="min-w-0">
                <span className="tabular-money">
                  {formatCurrency(r.amount)}
                </span>
                <span className="text-muted-foreground ml-2 text-xs">
                  {[formatDate(r.date), r.account?.name]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground hover:text-destructive -mr-1 shrink-0"
                onClick={() => onDeleteRepayment(r.id)}
                aria-label={`Delete repayment of ${formatCurrency(r.amount)}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function LoansClient({
  loans,
  accounts,
  summary,
}: {
  loans: PersonalLoan[];
  accounts: Account[];
  summary: LoanSummary;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [writeOffTarget, setWriteOffTarget] = useState<WriteOffTarget | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);
  const [writingOff, setWritingOff] = useState(false);

  const activeLoans = loans.filter((l) => loanStatus(l) === "active");
  const writtenOffLoans = loans.filter((l) => loanStatus(l) === "written_off");
  const settledLoans = loans.filter((l) => loanStatus(l) === "settled");
  const groups = [
    { title: "Active", loans: activeLoans },
    { title: "Written off", loans: writtenOffLoans },
    { title: "Settled", loans: settledLoans },
  ].filter((group) => group.loans.length > 0);

  const activeNote = (direction: PersonalLoan["direction"]) => {
    const count = activeLoans.filter((l) => l.direction === direction).length;
    if (count === 0) return "Nothing pending";
    return `${count} active loan${count === 1 ? "" : "s"}`;
  };
  // Only money you lent and lost; debts you no longer owe aren't a loss.
  const lostLoans = writtenOffLoans.filter((l) => l.direction === "lent");
  const lostAmount = lostLoans.reduce(
    (sum, l) => sum + Number(l.written_off_amount ?? 0),
    0
  );

  async function handleCreate(data: Parameters<typeof createLoan>[0]) {
    setLoading(true);
    const result = await runAction(() => createLoan(data));
    setLoading(false);

    if (result.success) {
      toast.success("Loan recorded");
      setOpen(false);
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);

    const result =
      deleteTarget.type === "loan"
        ? await runAction(() => deleteLoan(deleteTarget.id))
        : await runAction(() => deleteRepayment(deleteTarget.id));

    setDeleting(false);

    if (result.success) {
      toast.success(
        deleteTarget.type === "loan" ? "Loan deleted" : "Repayment deleted"
      );
      setDeleteTarget(null);
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  async function handleConfirmWriteOff() {
    if (!writeOffTarget) return;
    setWritingOff(true);
    const result = await runAction(() => writeOffLoan(writeOffTarget.id));
    setWritingOff(false);

    if (result.success) {
      toast.success(`Marked as ${loanWriteOffLabel(writeOffTarget.direction)}`);
      setWriteOffTarget(null);
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  async function handleUndoWriteOff(id: string) {
    const result = await runAction(() => undoWriteOffLoan(id));
    if (result.success) {
      toast.success("Loan restored");
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  const deleteDescription =
    deleteTarget?.type === "loan"
      ? `The loan ${deleteTarget.direction === "lent" ? "to" : "from"} ${deleteTarget.name} and all its repayments will be permanently removed.`
      : "This repayment will be permanently removed and the loan balance will be updated.";

  const writeOffDescription = writeOffTarget
    ? writeOffTarget.direction === "lent"
      ? `Mark ${writeOffTarget.name} as a bad debtor? The remaining ${formatCurrency(writeOffTarget.outstanding)} will no longer count as owed to you. Your account balance won't change — the money already left when you lent it.`
      : `Mark this as unrepayable? The remaining ${formatCurrency(writeOffTarget.outstanding)} you owe ${writeOffTarget.name} will be written off. Your account balance won't change — you keep the cash you already have.`
    : "";

  return (
    <div className="space-y-6">
      <PageHeader
        title={PAGE_META["/loans"].title}
        subtitle={PAGE_META["/loans"].subtitle}
        actions={
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger render={<Button size="sm" />}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add loan
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Record loan</DialogTitle>
              </DialogHeader>
              <LoanForm
                accounts={accounts}
                onSubmit={handleCreate}
                onCancel={() => setOpen(false)}
                loading={loading}
              />
            </DialogContent>
          </Dialog>
        }
      />

      {loans.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <SummaryTile
            label="Owed to you"
            amount={summary.owedToYou}
            tone="income"
            note={activeNote("lent")}
          />
          <SummaryTile
            label="You owe"
            amount={summary.youOwe}
            tone="warning"
            note={activeNote("borrowed")}
          />
          <SummaryTile
            label="Lost to write-offs"
            amount={lostAmount}
            tone="expense"
            note={
              lostLoans.length === 0
                ? "No money lost"
                : `${lostLoans.length} loan${lostLoans.length === 1 ? "" : "s"} not fully repaid`
            }
            className="col-span-2 lg:col-span-1"
          />
        </div>
      )}

      <ConfirmDialog
        open={!!writeOffTarget}
        onOpenChange={(open) => !open && setWriteOffTarget(null)}
        title={`Mark as ${writeOffTarget ? loanWriteOffLabel(writeOffTarget.direction) : ""}?`}
        description={writeOffDescription}
        confirmLabel="Write Off"
        onConfirm={handleConfirmWriteOff}
        loading={writingOff}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete this entry?"
        description={deleteDescription}
        onConfirm={handleConfirmDelete}
        loading={deleting}
      />

      {loans.length === 0 && (
        <EmptyState
          icon={HandCoins}
          title="No loans recorded"
          description="Track money lent to or borrowed from friends and family without counting it as expense or income."
          action={
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add loan
            </Button>
          }
        />
      )}

      {groups.map((group) => (
        <section key={group.title} className="space-y-2">
          <h2 className="flex items-center gap-2 px-1 text-sm font-semibold">
            {group.title}
            <span className="text-muted-foreground font-normal tabular-nums">
              {group.loans.length}
            </span>
          </h2>
          <ul className="surface-panel divide-border/60 divide-y">
            {group.loans.map((loan) => (
              <LoanRow
                key={loan.id}
                loan={loan}
                accounts={accounts}
                onRefresh={() => router.refresh()}
                onDeleteLoan={(l) =>
                  setDeleteTarget({
                    type: "loan",
                    id: l.id,
                    name: l.person_name,
                    direction: l.direction,
                  })
                }
                onDeleteRepayment={(id) =>
                  setDeleteTarget({ type: "repayment", id })
                }
                onWriteOff={(l) =>
                  setWriteOffTarget({
                    id: l.id,
                    name: l.person_name,
                    direction: l.direction,
                    outstanding: l.outstanding_amount ?? 0,
                  })
                }
                onUndoWriteOff={handleUndoWriteOff}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
