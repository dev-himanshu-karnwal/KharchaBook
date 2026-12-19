import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeCardBill,
  getBillDates,
  getDueDate,
  type CardLedgerEntry,
} from "../credit-card-cycle.ts";

const card = (balance: number, statement_day = 3, payment_due_day = 23) => ({
  balance,
  statement_day,
  payment_due_day,
});

test("bill dates: on the bill day itself, that day's bill is the latest", () => {
  assert.deepEqual(getBillDates(3, "2026-12-03"), {
    previous: "2026-11-03",
    last: "2026-12-03",
    next: "2027-01-03",
  });
});

test("bill dates: the day before the bill day still belongs to last month's bill", () => {
  assert.equal(getBillDates(3, "2026-12-02").last, "2026-11-03");
});

test("bill dates: day 31 clamps to the end of short months", () => {
  assert.deepEqual(getBillDates(31, "2027-03-15"), {
    previous: "2027-01-31",
    last: "2027-02-28",
    next: "2027-03-31",
  });
  assert.equal(getBillDates(31, "2028-02-29").last, "2028-02-29");
});

test("bill dates: crosses the year boundary", () => {
  assert.deepEqual(getBillDates(20, "2027-01-05"), {
    previous: "2026-11-20",
    last: "2026-12-20",
    next: "2027-01-20",
  });
});

test("due date: later in the same month, or next month", () => {
  assert.equal(getDueDate("2026-12-03", 23), "2026-12-23");
  assert.equal(getDueDate("2026-12-20", 5), "2027-01-05");
  // Due day equal to the bill day means next month.
  assert.equal(getDueDate("2026-12-03", 3), "2027-01-03");
  assert.equal(getDueDate("2027-01-31", 30), "2027-02-28");
});

test("a spend ON the bill day goes to the next cycle, not the bill", () => {
  // Bill day 3. Outstanding now 7,000 = 5,000 billed + 2,000 spent on Dec 3.
  const entries: CardLedgerEntry[] = [
    { date: "2026-12-03", kind: "charge", delta: 2000 },
  ];
  const bill = computeCardBill(card(7000), entries, "2026-12-10")!;
  assert.equal(bill.billPeriodStart, "2026-11-03");
  assert.equal(bill.billPeriodEnd, "2026-12-02");
  assert.equal(bill.billAmount, 5000);
  assert.equal(bill.unbilledCharges, 2000);
  assert.equal(bill.cycleStart, "2026-12-03");
  assert.equal(bill.cycleEnd, "2027-01-02");
  assert.equal(bill.nextBillDate, "2027-01-03");
});

test("a spend the day before the bill day is on the bill", () => {
  // Entries before the last bill date aren't in the ledger slice at all;
  // the whole 5,000 outstanding was there at bill time.
  const bill = computeCardBill(card(5000), [], "2026-12-10")!;
  assert.equal(bill.billAmount, 5000);
  assert.equal(bill.unbilledCharges, 0);
});

test("payments after the bill reduce what's still due", () => {
  const entries: CardLedgerEntry[] = [
    { date: "2026-12-05", kind: "charge", delta: 1000 },
    { date: "2026-12-08", kind: "payment", delta: -3000 },
  ];
  // Billed 5,000; +1,000 new spend; −3,000 paid → outstanding 3,000.
  const bill = computeCardBill(card(3000), entries, "2026-12-10")!;
  assert.equal(bill.billAmount, 5000);
  assert.equal(bill.paidSinceBill, 3000);
  assert.equal(bill.remainingDue, 2000);
  assert.equal(bill.status, "due");
  assert.equal(bill.daysUntilDue, 13);
});

test("status: paid, due soon, overdue, no dues", () => {
  const paid = computeCardBill(
    card(0),
    [{ date: "2026-12-04", kind: "payment", delta: -5000 }],
    "2026-12-10"
  )!;
  assert.equal(paid.status, "paid");
  assert.equal(paid.remainingDue, 0);

  assert.equal(
    computeCardBill(card(5000), [], "2026-12-21")!.status,
    "due_soon"
  );
  assert.equal(computeCardBill(card(5000), [], "2026-12-23")!.daysUntilDue, 0);

  const overdue = computeCardBill(card(5000), [], "2026-12-25")!;
  assert.equal(overdue.status, "overdue");
  assert.equal(overdue.daysUntilDue, -2);

  assert.equal(computeCardBill(card(0), [], "2026-12-10")!.status, "no_dues");
});

test("no bill generation day → no bill", () => {
  assert.equal(
    computeCardBill(
      { balance: 100, statement_day: null, payment_due_day: 5 },
      [],
      "2026-12-10"
    ),
    null
  );
});
