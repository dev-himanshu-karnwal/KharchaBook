import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isIsoDate,
  isUuid,
  safeRedirectPath,
  validateAmount,
  validateNewPassword,
  validateOptionalText,
} from "../validation.ts";

test("safeRedirectPath keeps same-site paths only", () => {
  assert.equal(safeRedirectPath("/reset-password"), "/reset-password");
  assert.equal(safeRedirectPath("/settings?tab=1"), "/settings?tab=1");
  for (const bad of [
    "@evil.com",
    "//evil.com",
    "/\\evil.com",
    "https://evil.com",
    "evil.com",
    "",
    null,
    "/\u0000x",
  ]) {
    assert.equal(safeRedirectPath(bad), "/", String(bad));
  }
});

test("validateAmount", () => {
  assert.deepEqual(validateAmount(12.5), { ok: true, value: 12.5 });
  assert.equal(validateAmount(0).ok, false);
  assert.equal(validateAmount(-1).ok, false);
  assert.equal(validateAmount(1.005).ok, false);
  assert.equal(validateAmount(Number.NaN).ok, false);
  assert.equal(validateAmount("10" as unknown as number).ok, false);
  assert.equal(validateAmount(1e15).ok, false);
});

test("isIsoDate rejects impossible dates", () => {
  assert.equal(isIsoDate("2026-02-28"), true);
  assert.equal(isIsoDate("2028-02-29"), true);
  assert.equal(isIsoDate("2026-02-30"), false);
  assert.equal(isIsoDate("2026-13-01"), false);
  assert.equal(isIsoDate("26-01-01"), false);
});

test("isUuid", () => {
  assert.equal(isUuid("3f2b8c1e-9d4a-4b6e-8f1a-2c3d4e5f6a7b"), true);
  assert.equal(isUuid("1; drop table"), false);
});

test("validateOptionalText trims and caps length", () => {
  assert.deepEqual(validateOptionalText("  hi "), { ok: true, value: "hi" });
  assert.deepEqual(validateOptionalText("   "), { ok: true, value: null });
  assert.equal(validateOptionalText("x".repeat(501)).ok, false);
});

test("validateNewPassword", () => {
  assert.match(validateNewPassword("short")!, /at least 8/);
  assert.match(validateNewPassword("longenough", "different")!, /match/);
  assert.equal(validateNewPassword("longenough", "longenough"), null);
});

test("formatCurrency always shows two decimals", async () => {
  const { formatCurrency } = await import("../utils.ts");
  assert.equal(formatCurrency(3164.4), "₹3,164.40");
  assert.equal(formatCurrency(26250), "₹26,250.00");
  assert.equal(formatCurrency(100631.756), "₹1,00,631.76");
  assert.equal(formatCurrency(-59775.06), "-₹59,775.06");
});
