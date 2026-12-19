/**
 * Credit card billing cycles.
 *
 * Rule: a bill is generated on the card's bill generation day (statement day).
 * The bill generated on day S covers activity from the previous bill date up
 * to the day *before* S. Anything dated on S or later belongs to the next
 * cycle — e.g. with a bill day of the 3rd, a purchase on the 3rd lands on next
 * month's bill.
 *
 * Days past the end of a short month clamp to its last day (bill day 31 →
 * 28/29 Feb). All dates are ISO `YYYY-MM-DD` strings in the app's timezone.
 */

export type CardLedgerKind = "charge" | "refund" | "payment" | "loan";

export interface CardLedgerEntry {
  date: string;
  kind: CardLedgerKind;
  /** Change to outstanding: + increases what you owe, − reduces it. */
  delta: number;
}

export type CardBillStatus =
  | "no_dues"
  | "paid"
  | "due"
  | "due_soon"
  | "overdue";

export interface CardBill {
  /** Current open cycle, still collecting charges. */
  cycleStart: string;
  cycleEnd: string;
  /** Date the next bill is generated (cycleEnd + 1 day). */
  nextBillDate: string;
  /** Charges dated in the open cycle (not yet billed). */
  unbilledCharges: number;

  /** Most recently generated bill. */
  billPeriodStart: string;
  billPeriodEnd: string;
  billGeneratedOn: string;
  dueDate: string | null;
  /** Outstanding at the end of the bill period. */
  billAmount: number;
  /** Payments and refunds since the bill was generated. */
  paidSinceBill: number;
  remainingDue: number;
  status: CardBillStatus;
  /** Days until the due date (negative once overdue); null without a due day. */
  daysUntilDue: number | null;
}

const DUE_SOON_DAYS = 3;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function shiftMonth(
  year: number,
  month: number,
  delta: number
): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** ISO date for `day` in the given month, clamped to the month's length. */
export function clampedDate(year: number, month: number, day: number): string {
  const d = Math.min(day, daysInMonth(year, month));
  return `${year}-${pad(month)}-${pad(d)}`;
}

function parts(iso: string): { year: number; month: number; day: number } {
  return {
    year: Number(iso.slice(0, 4)),
    month: Number(iso.slice(5, 7)),
    day: Number(iso.slice(8, 10)),
  };
}

export function addDays(iso: string, days: number): string {
  const { year, month, day } = parts(iso);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = parts(fromIso);
  const b = parts(toIso);
  return Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) -
      Date.UTC(a.year, a.month - 1, a.day)) /
      86_400_000
  );
}

/** Bill dates around `today`: the last one generated (≤ today), the one before, and the next. */
export function getBillDates(
  statementDay: number,
  today: string
): { previous: string; last: string; next: string } {
  const t = parts(today);
  let anchor = { year: t.year, month: t.month };
  if (clampedDate(t.year, t.month, statementDay) > today) {
    anchor = shiftMonth(t.year, t.month, -1);
  }

  const prev = shiftMonth(anchor.year, anchor.month, -1);
  const next = shiftMonth(anchor.year, anchor.month, 1);

  return {
    previous: clampedDate(prev.year, prev.month, statementDay),
    last: clampedDate(anchor.year, anchor.month, statementDay),
    next: clampedDate(next.year, next.month, statementDay),
  };
}

/** Due date for a bill generated on `billDate`: the first `dueDay` after it. */
export function getDueDate(billDate: string, dueDay: number): string {
  const b = parts(billDate);
  const sameMonth = clampedDate(b.year, b.month, dueDay);
  if (sameMonth > billDate) return sameMonth;
  const next = shiftMonth(b.year, b.month, 1);
  return clampedDate(next.year, next.month, dueDay);
}

/**
 * Works out the current cycle and the latest bill for a card from its current
 * outstanding and every ledger entry dated on/after the last bill date.
 */
export function computeCardBill(
  card: {
    balance: number;
    statement_day: number | null;
    payment_due_day: number | null;
  },
  entriesSinceLastBill: CardLedgerEntry[],
  today: string
): CardBill | null {
  if (card.statement_day === null) return null;

  const { previous, last, next } = getBillDates(card.statement_day, today);

  let changeSinceBill = 0;
  let unbilledCharges = 0;
  let paidSinceBill = 0;

  for (const entry of entriesSinceLastBill) {
    if (entry.date < last) continue;
    changeSinceBill += entry.delta;
    if (entry.delta > 0) unbilledCharges += entry.delta;
    if (
      (entry.kind === "payment" || entry.kind === "refund") &&
      entry.delta < 0
    ) {
      paidSinceBill += -entry.delta;
    }
  }

  const round = (n: number) => Math.round(n * 100) / 100;
  const billAmount = round(Math.max(0, Number(card.balance) - changeSinceBill));
  const remainingDue = round(Math.max(0, billAmount - paidSinceBill));

  const dueDate =
    card.payment_due_day !== null
      ? getDueDate(last, card.payment_due_day)
      : null;
  const daysUntilDue = dueDate ? daysBetween(today, dueDate) : null;

  let status: CardBillStatus;
  if (billAmount === 0) status = "no_dues";
  else if (remainingDue === 0) status = "paid";
  else if (daysUntilDue !== null && daysUntilDue < 0) status = "overdue";
  else if (daysUntilDue !== null && daysUntilDue <= DUE_SOON_DAYS) {
    status = "due_soon";
  } else status = "due";

  return {
    cycleStart: last,
    cycleEnd: addDays(next, -1),
    nextBillDate: next,
    unbilledCharges: round(unbilledCharges),
    billPeriodStart: previous,
    billPeriodEnd: addDays(last, -1),
    billGeneratedOn: last,
    dueDate,
    billAmount,
    paidSinceBill: round(paidSinceBill),
    remainingDue,
    status,
    daysUntilDue,
  };
}

export function describeBillStatus(bill: CardBill): string {
  switch (bill.status) {
    case "no_dues":
      return "No dues on last bill";
    case "paid":
      return "Bill paid";
    case "overdue":
      return `Overdue by ${Math.abs(bill.daysUntilDue ?? 0)} day${Math.abs(bill.daysUntilDue ?? 0) === 1 ? "" : "s"}`;
    case "due_soon":
      return bill.daysUntilDue === 0
        ? "Due today"
        : `Due in ${bill.daysUntilDue} day${bill.daysUntilDue === 1 ? "" : "s"}`;
    case "due":
      return bill.daysUntilDue !== null
        ? `Due in ${bill.daysUntilDue} days`
        : "Bill unpaid";
  }
}
