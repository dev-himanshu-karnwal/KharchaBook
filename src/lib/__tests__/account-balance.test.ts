import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeTransactionBalanceDeltas,
  loanBalanceDelta,
  repaymentBalanceDelta,
} from "../account-balance.ts";

// These are the rules the SQL functions (_txn_delta, _loan_delta) mirror.
const bank = {
  id: "bank",
  type: "bank",
  nature: "asset",
  balance: 1000,
} as const;
const card = {
  id: "card",
  type: "credit_card",
  nature: "liability",
  balance: 500,
} as const;
const accounts = new Map<string, typeof bank | typeof card>([
  ["bank", bank],
  ["card", card],
]);

const deltas = (
  type: "income" | "expense" | "transfer",
  from: string,
  to: string | null = null
) =>
  computeTransactionBalanceDeltas(
    { type, amount: 100, account_id: from, transfer_to_account_id: to },
    accounts as never
  ).map((d) => [d.accountId, d.delta]);

test("asset and card transaction signs", () => {
  assert.deepEqual(deltas("expense", "bank"), [["bank", -100]]);
  assert.deepEqual(deltas("income", "bank"), [["bank", 100]]);
  assert.deepEqual(deltas("expense", "card"), [["card", 100]]);
  assert.deepEqual(deltas("income", "card"), [["card", -100]]);
  // Paying a card bill: bank down, card outstanding down.
  assert.deepEqual(deltas("transfer", "bank", "card"), [
    ["bank", -100],
    ["card", -100],
  ]);
});

test("loan and repayment signs", () => {
  assert.equal(loanBalanceDelta(bank, "lent", 100, "create"), -100);
  assert.equal(loanBalanceDelta(bank, "borrowed", 100, "create"), 100);
  assert.equal(loanBalanceDelta(card, "lent", 100, "create"), 100);
  assert.equal(repaymentBalanceDelta(bank, "lent", 100, "create"), 100);
  assert.equal(repaymentBalanceDelta(card, "borrowed", 100, "create"), 100);
  assert.equal(repaymentBalanceDelta(bank, "lent", 100, "reverse"), -100);
});
