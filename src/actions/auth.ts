"use server";

import { headers } from "next/headers";
import { createClient, getAuthClaims } from "@/utils/supabase/server";
import { validateNewPassword } from "@/lib/validation";
import type { ActionResult } from "@/lib/types";

function readEmail(formData: FormData): string {
  return String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
}

function readPassword(formData: FormData): string {
  return String(formData.get("password") ?? "");
}

/**
 * When Supabase is unreachable its gateway answers with an HTML page, which
 * auth-js surfaces as a raw JSON parse or fetch error. Hide that from users.
 */
function authErrorMessage(error: { name: string; message: string }): string {
  if (
    error.name === "AuthUnknownError" ||
    error.name === "AuthRetryableFetchError"
  ) {
    console.error("Supabase Auth unavailable:", error);
    return "The sign-in service is temporarily unavailable. Please try again in a minute.";
  }
  return error.message;
}

/**
 * Base URL for links in auth emails. A configured NEXT_PUBLIC_SITE_URL wins,
 * so a spoofed Host/Origin header can't point reset links at another site.
 */
async function getOrigin(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "");
  if (configured) return configured;

  const h = await headers();
  const origin = h.get("origin");
  if (origin) return origin;

  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "http";
  if (host) return `${proto}://${host}`;

  return "";
}

function isValidEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export async function login(formData: FormData): Promise<ActionResult> {
  const email = readEmail(formData);
  const password = readPassword(formData);

  if (!email || !password) {
    return { success: false, error: "Email and password are required" };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) return { success: false, error: authErrorMessage(error) };
  return { success: true, data: undefined };
}

export async function signup(
  formData: FormData
): Promise<ActionResult<{ needsConfirmation: boolean }>> {
  const email = readEmail(formData);
  const password = readPassword(formData);
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (!email || !password) {
    return { success: false, error: "Email and password are required" };
  }
  if (!isValidEmail(email)) {
    return { success: false, error: "Enter a valid email address" };
  }
  const passwordError = validateNewPassword(password, confirmPassword);
  if (passwordError) return { success: false, error: passwordError };

  const origin = await getOrigin();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: origin ? `${origin}/auth/callback` : undefined,
    },
  });

  if (error) return { success: false, error: authErrorMessage(error) };

  // Confirm-email on + existing confirmed user → fake user, empty identities
  if (data.user && !data.session && (data.user.identities?.length ?? 0) === 0) {
    return {
      success: false,
      error: "An account with this email already exists. Sign in instead.",
    };
  }

  return {
    success: true,
    data: { needsConfirmation: !data.session },
  };
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
}

/**
 * Sends a password reset link. Always reports success so the form can't be
 * used to find out which emails have accounts.
 */
export async function requestPasswordReset(
  formData: FormData
): Promise<ActionResult> {
  const email = readEmail(formData);
  if (!email || !isValidEmail(email)) {
    return { success: false, error: "Enter a valid email address" };
  }

  const origin = await getOrigin();
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: origin
      ? `${origin}/auth/callback?next=/reset-password`
      : undefined,
  });

  if (
    error &&
    (error.name === "AuthUnknownError" ||
      error.name === "AuthRetryableFetchError")
  ) {
    return { success: false, error: authErrorMessage(error) };
  }
  if (error) console.error("resetPasswordForEmail:", error.message);
  return { success: true, data: undefined };
}

/** Sets a new password for the signed-in user (after a reset link). */
export async function setNewPassword(
  formData: FormData
): Promise<ActionResult> {
  const password = readPassword(formData);
  const confirm = String(formData.get("confirmPassword") ?? "");
  const passwordError = validateNewPassword(password, confirm);
  if (passwordError) return { success: false, error: passwordError };

  const supabase = await createClient();
  const user = await getAuthClaims(supabase);
  if (!user) {
    return {
      success: false,
      error: "Your reset link has expired. Request a new one.",
    };
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { success: false, error: authErrorMessage(error) };
  return { success: true, data: undefined };
}

/** Change password from Settings; the current password is checked first. */
export async function changePassword(
  formData: FormData
): Promise<ActionResult> {
  const current = String(formData.get("currentPassword") ?? "");
  const password = readPassword(formData);
  const confirm = String(formData.get("confirmPassword") ?? "");

  if (!current) {
    return { success: false, error: "Enter your current password" };
  }
  const passwordError = validateNewPassword(password, confirm);
  if (passwordError) return { success: false, error: passwordError };
  if (password === current) {
    return {
      success: false,
      error: "New password must be different from the current one",
    };
  }

  const supabase = await createClient();
  const user = await getAuthClaims(supabase);
  if (!user?.email) return { success: false, error: "Not authenticated" };

  const { error: verifyError } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: current,
  });
  if (verifyError) {
    return { success: false, error: "Current password is incorrect" };
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { success: false, error: authErrorMessage(error) };
  return { success: true, data: undefined };
}

/** Starts an email change; Supabase emails a confirmation link. */
export async function changeEmail(formData: FormData): Promise<ActionResult> {
  const email = readEmail(formData);
  if (!isValidEmail(email)) {
    return { success: false, error: "Enter a valid email address" };
  }

  const supabase = await createClient();
  const user = await getAuthClaims(supabase);
  if (!user) return { success: false, error: "Not authenticated" };
  if (user.email?.toLowerCase() === email) {
    return { success: false, error: "That is already your email" };
  }

  const origin = await getOrigin();
  const { error } = await supabase.auth.updateUser(
    { email },
    {
      emailRedirectTo: origin
        ? `${origin}/auth/callback?next=/settings`
        : undefined,
    }
  );
  if (error) return { success: false, error: authErrorMessage(error) };
  return { success: true, data: undefined };
}

/** Signs out this browser and every other device. */
export async function logoutEverywhere(): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut({ scope: "global" });
  if (error) return { success: false, error: authErrorMessage(error) };
  return { success: true, data: undefined };
}

/** Permanently deletes the user and all their data. */
export async function deleteMyAccount(
  formData: FormData
): Promise<ActionResult> {
  const confirmation = String(formData.get("confirmation") ?? "").trim();
  if (confirmation !== "DELETE") {
    return { success: false, error: "Type DELETE to confirm" };
  }

  const supabase = await createClient();
  const user = await getAuthClaims(supabase);
  if (!user) return { success: false, error: "Not authenticated" };

  const { error } = await supabase.rpc("delete_my_account");
  if (error) {
    console.error("delete_my_account:", error.message);
    return {
      success: false,
      error: "Couldn’t delete your account. Please try again.",
    };
  }

  await supabase.auth.signOut();
  return { success: true, data: undefined };
}
