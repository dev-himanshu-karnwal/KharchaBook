"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { formatDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { deleteTransaction, updateTransaction } from "@/actions/transactions";
import { deleteLoan, deleteRepayment } from "@/actions/loans";
import { TransactionForm } from "./transaction-form";
import { ActivityRow } from "@/components/shared/activity-row";
import { toast } from "sonner";
import { runAction } from "@/lib/run-action";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, FilterX } from "lucide-react";
import type {
  Account,
  Category,
  PersonalLoan,
  Transaction,
  UpdateTransactionInput,
} from "@/lib/types";
import {
  DEFAULT_ACTIVITY_FILTERS,
  buildActivityFeed,
  computeActivitySummary,
  filterActivity,
  getSignedAmount,
  groupActivityByDate,
  hasActiveActivityFilters,
  sortActivity,
  type ActivityFilters,
  type ActivityItem,
} from "@/lib/activity-feed";
import { TransactionToolbar } from "./transaction-toolbar";
import { PageHeader } from "@/components/v2/page-header";
import { PAGE_META } from "@/lib/nav";
import { useTransactionDialog } from "@/components/providers/transaction-dialog-provider";
import { Plus } from "lucide-react";

function filtersFromSearchParams(params: URLSearchParams): ActivityFilters {
  const uncategorized = params.get("uncategorized");
  const categoryId =
    params.get("categoryId") ??
    (uncategorized ? `uncategorized-${uncategorized}` : "");

  const typeParam = params.get("type");
  const validTypes = [
    "income",
    "expense",
    "transfer",
    "loan",
    "loan_lent",
    "loan_borrowed",
    "loan_repayment",
    "loan_write_off",
  ] as const;
  const type =
    typeParam && validTypes.includes(typeParam as (typeof validTypes)[number])
      ? (typeParam as ActivityFilters["type"])
      : "all";

  return {
    ...DEFAULT_ACTIVITY_FILTERS,
    categoryId,
    type,
    dateFrom: params.get("dateFrom") ?? "",
    dateTo: params.get("dateTo") ?? "",
  };
}

function deleteDescription(item: ActivityItem): string {
  if (item.kind === "transaction") {
    return "This transaction will be permanently removed and account balances will be updated.";
  }
  if (item.kind === "loan") {
    return "This loan and all its repayments will be permanently removed and account balances will be reversed.";
  }
  if (item.kind === "write_off") {
    return "Written-off records cannot be deleted. Restore the loan from the Loans page if needed.";
  }
  return "This repayment will be permanently removed and the loan balance will be updated.";
}

/** Rows rendered per batch; keeps very large ledgers snappy. */
const RENDER_BATCH = 150;

export function TransactionList({
  transactions,
  loans,
  accounts,
  categories,
}: {
  transactions: Transaction[];
  loans: PersonalLoan[];
  accounts: Account[];
  categories: Category[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    setOpen: setAddOpen,
    data: dialogData,
    prefetch,
    invalidate,
  } = useTransactionDialog();
  const meta = PAGE_META["/transactions"];
  const [filters, setFilters] = useState<ActivityFilters>(() =>
    filtersFromSearchParams(searchParams)
  );
  const [editingTxn, setEditingTxn] = useState<Transaction | null>(null);
  const [deletingItem, setDeletingItem] = useState<ActivityItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  // Filter against a deferred copy so typing in search stays responsive on
  // large ledgers.
  const deferredFilters = useDeferredValue(filters);
  const [visibleCount, setVisibleCount] = useState(RENDER_BATCH);
  const [prevFilters, setPrevFilters] = useState(deferredFilters);
  if (deferredFilters !== prevFilters) {
    setPrevFilters(deferredFilters);
    setVisibleCount(RENDER_BATCH);
  }

  const allItems = useMemo(
    () => buildActivityFeed(transactions, loans),
    [transactions, loans]
  );

  const filtered = useMemo(() => {
    const matched = filterActivity(allItems, deferredFilters);
    return sortActivity(
      matched,
      deferredFilters.sortField,
      deferredFilters.sortDir,
      loans
    );
  }, [allItems, deferredFilters, loans]);

  // Render rows progressively; totals and selection still use every match.
  const visible = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount]
  );
  const hiddenCount = filtered.length - visible.length;

  const grouped = useMemo(
    () =>
      deferredFilters.sortField === "date"
        ? groupActivityByDate(visible, deferredFilters.sortDir)
        : null,
    [visible, deferredFilters.sortField, deferredFilters.sortDir]
  );

  const filteredIds = useMemo(
    () => new Set(filtered.map((item) => item.id)),
    [filtered]
  );

  const effectiveSelectedIds = useMemo(() => {
    const next = new Set<string>();
    for (const id of selectedIds) {
      if (filteredIds.has(id)) next.add(id);
    }
    return next;
  }, [selectedIds, filteredIds]);

  const selectedItems = useMemo(
    () => filtered.filter((item) => effectiveSelectedIds.has(item.id)),
    [filtered, effectiveSelectedIds]
  );

  const summaryItems = selectedItems.length > 0 ? selectedItems : filtered;

  const summary = useMemo(
    () => computeActivitySummary(summaryItems),
    [summaryItems]
  );

  const allVisibleSelected =
    filtered.length > 0 &&
    filtered.every((item) => effectiveSelectedIds.has(item.id));

  function toggleItemSelection(id: string, selected: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (selected) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
      return;
    }
    setSelectedIds(new Set(filtered.map((item) => item.id)));
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  function startEditing(txn: Transaction) {
    // Budgets power the over-budget hint in the form.
    prefetch();
    setEditingTxn(txn);
  }

  async function handleUpdate(data: UpdateTransactionInput) {
    if (!editingTxn) return;
    setLoading(true);
    const result = await runAction(() =>
      updateTransaction(editingTxn.id, data)
    );
    setLoading(false);

    if (result.success) {
      toast.success("Transaction updated");
      setEditingTxn(null);
      invalidate();
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingItem) return;
    setDeleting(true);

    let result;
    if (deletingItem.kind === "write_off") {
      toast.error("Restore the loan from the Loans page instead of deleting.");
      setDeleting(false);
      setDeletingItem(null);
      return;
    }
    if (deletingItem.kind === "transaction" && deletingItem.transaction) {
      const transactionId = deletingItem.transaction.id;
      result = await runAction(() => deleteTransaction(transactionId));
    } else if (deletingItem.kind === "loan" && deletingItem.loanId) {
      const loanId = deletingItem.loanId;
      result = await runAction(() => deleteLoan(loanId));
    } else if (deletingItem.kind === "repayment") {
      const repaymentId = deletingItem.id.replace("repayment-", "");
      result = await runAction(() => deleteRepayment(repaymentId));
    } else {
      setDeleting(false);
      return;
    }

    setDeleting(false);

    if (result.success) {
      toast.success("Deleted");
      setDeletingItem(null);
      invalidate();
      router.refresh();
    } else {
      toast.error(result.error);
    }
  }

  const emptyAll = allItems.length === 0;
  const emptyFiltered = !emptyAll && filtered.length === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title={meta.title}
        subtitle={meta.subtitle}
        className="mb-0 hidden lg:flex"
        actions={
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" />
            Add transaction
          </Button>
        }
      />

      <Dialog
        open={!!editingTxn}
        onOpenChange={(open) => !open && setEditingTxn(null)}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit transaction</DialogTitle>
            <DialogDescription>
              Change anything — account balances are updated to match.
            </DialogDescription>
          </DialogHeader>
          {editingTxn && (
            <TransactionForm
              key={editingTxn.id}
              initial={editingTxn}
              accounts={accounts}
              categories={categories}
              budgets={dialogData.budgets}
              onSubmit={handleUpdate}
              onCancel={() => setEditingTxn(null)}
              loading={loading}
            />
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deletingItem}
        onOpenChange={(open) => !open && setDeletingItem(null)}
        title="Delete this entry?"
        description={deletingItem ? deleteDescription(deletingItem) : ""}
        onConfirm={handleConfirmDelete}
        loading={deleting}
      />

      {!emptyAll && (
        <div className="surface-panel p-3 md:p-4">
          <TransactionToolbar
            filters={filters}
            onChange={setFilters}
            accounts={accounts}
            categories={categories}
            totalCount={allItems.length}
            filteredCount={filtered.length}
            summary={summary}
            selectedCount={selectedItems.length}
            allVisibleSelected={allVisibleSelected}
            onToggleSelectAll={toggleSelectAll}
            onClearSelection={clearSelection}
          />
        </div>
      )}

      {emptyAll && (
        <EmptyState
          icon={ArrowLeftRight}
          title="No activity yet"
          description="Add a transaction or record a loan to start tracking your finances."
          action={
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add transaction
            </Button>
          }
        />
      )}

      {emptyFiltered && (
        <EmptyState
          icon={FilterX}
          title="No matching items"
          description="Try adjusting your filters to find what you're looking for."
          action={
            hasActiveActivityFilters(filters) ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setFilters(DEFAULT_ACTIVITY_FILTERS)}
              >
                Clear filters
              </Button>
            ) : undefined
          }
        />
      )}

      {grouped &&
        grouped.map(([date, items]) => (
          <div key={date} className="space-y-2">
            <h3 className="text-muted-foreground px-1 text-xs font-semibold tracking-[0.12em] uppercase">
              {formatDate(date)}
            </h3>
            <div className="surface-panel divide-border/60 divide-y overflow-hidden p-1">
              {items.map((item) => (
                <ActivityRow
                  key={item.id}
                  item={item}
                  signedAmount={getSignedAmount(item, loans)}
                  onEdit={startEditing}
                  onDelete={setDeletingItem}
                  selectable
                  selected={effectiveSelectedIds.has(item.id)}
                  onSelectChange={(selected) =>
                    toggleItemSelection(item.id, selected)
                  }
                />
              ))}
            </div>
          </div>
        ))}

      {!grouped && visible.length > 0 && (
        <div className="surface-panel divide-border/60 divide-y overflow-hidden p-1">
          {visible.map((item) => (
            <ActivityRow
              key={item.id}
              item={item}
              signedAmount={getSignedAmount(item, loans)}
              onEdit={startEditing}
              onDelete={setDeletingItem}
              selectable
              selected={selectedIds.has(item.id)}
              onSelectChange={(selected) =>
                toggleItemSelection(item.id, selected)
              }
            />
          ))}
        </div>
      )}

      {hiddenCount > 0 && (
        <div className="flex flex-col items-center gap-2 pt-2">
          <p className="text-muted-foreground text-xs tabular-nums">
            Showing {visible.length} of {filtered.length}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setVisibleCount((count) => count + RENDER_BATCH)}
          >
            Show {Math.min(RENDER_BATCH, hiddenCount)} more
          </Button>
        </div>
      )}
    </div>
  );
}
