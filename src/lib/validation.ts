/**
 * Server-side input checks for server actions. Server actions are public
 * endpoints, so nothing from the client is trusted: every action validates its
 * input here before touching the database (which re-checks the money rules).
 */

export type Validated<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const MAX_AMOUNT = 999_999_999_999;
export const MAX_DESCRIPTION = 500;
export const MAX_NAME = 100;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = ISO_DATE_RE.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d &&
    y >= 1970 &&
    y <= 2200
  );
}

export function oneOf<T extends string>(
  value: unknown,
  options: readonly T[]
): value is T {
  return typeof value === "string" && options.includes(value as T);
}

/** Positive amount with at most 2 decimals, within the DB column range. */
export function validateAmount(
  value: unknown,
  label = "Amount"
): Validated<number> {
  const n = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(n) || n <= 0) {
    return { ok: false, error: `${label} must be greater than zero` };
  }
  if (n > MAX_AMOUNT) return { ok: false, error: `${label} is too large` };
  if (Math.round(n * 100) / 100 !== n) {
    return {
      ok: false,
      error: `${label} can have at most 2 decimal places`,
    };
  }
  return { ok: true, value: n };
}

/** Any finite amount (e.g. an asset balance, which may be negative). */
export function validateBalance(
  value: unknown,
  label = "Balance"
): Validated<number> {
  const n = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(n)) return { ok: false, error: `${label} is invalid` };
  if (Math.abs(n) > MAX_AMOUNT) {
    return { ok: false, error: `${label} is too large` };
  }
  return { ok: true, value: Math.round(n * 100) / 100 };
}

/** Trimmed optional text; empty becomes null. */
export function validateOptionalText(
  value: unknown,
  max = MAX_DESCRIPTION,
  label = "Description"
): Validated<string | null> {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (typeof value !== "string") {
    return { ok: false, error: `${label} is invalid` };
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    return {
      ok: false,
      error: `${label} must be ${max} characters or fewer`,
    };
  }
  return { ok: true, value: trimmed || null };
}

export function validateRequiredText(
  value: unknown,
  label: string,
  max = MAX_NAME
): Validated<string> {
  if (typeof value !== "string" || !value.trim()) {
    return { ok: false, error: `${label} is required` };
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    return {
      ok: false,
      error: `${label} must be ${max} characters or fewer`,
    };
  }
  return { ok: true, value: trimmed };
}

export function validateColor(value: unknown): Validated<string | null> {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) {
    return { ok: true, value };
  }
  return { ok: false, error: "Color is invalid" };
}

export function validateDate(
  value: unknown,
  label = "Date"
): Validated<string> {
  return isIsoDate(value)
    ? { ok: true, value }
    : { ok: false, error: `${label} is invalid` };
}

/** Day-of-month setting (1–31) or null. */
export function validateDayOfMonth(
  value: unknown,
  label: string
): Validated<number | null> {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 31
  ) {
    return { ok: true, value };
  }
  return { ok: false, error: `${label} must be between 1 and 31` };
}

export const PASSWORD_MIN_LENGTH = 8;

export function validateNewPassword(
  password: string,
  confirm?: string
): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters`;
  }
  if (password.length > 72) {
    return "Password must be 72 characters or fewer";
  }
  if (confirm !== undefined && password !== confirm) {
    return "Passwords do not match";
  }
  return null;
}

/**
 * Only same-site paths are allowed as post-auth redirects. Rejects
 * protocol-relative (`//evil.com`), backslash tricks (`/\evil.com`) and
 * anything that would turn `${origin}${next}` into userinfo (`@evil.com`).
 */
export function safeRedirectPath(next: string | null | undefined): string {
  if (!next || typeof next !== "string") return "/";
  if (!next.startsWith("/")) return "/";
  if (next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f\\]/.test(next)) return "/";
  return next;
}

/** Turn a Postgres/PostgREST error into a message safe to show users. */
export function dbErrorMessage(error: { message?: string } | null): string {
  const message = error?.message ?? "";
  if (!message) return "Something went wrong. Please try again.";
  if (message.includes("accounts_liability_balance_nonneg")) {
    return "Outstanding cannot become negative";
  }
  if (message.includes("violates foreign key constraint")) {
    return "This item is still used elsewhere and can’t be changed this way.";
  }
  if (message.includes("Could not find the function")) {
    return "The database is missing the latest migration. Apply supabase/migrations, then try again.";
  }
  return message;
}
