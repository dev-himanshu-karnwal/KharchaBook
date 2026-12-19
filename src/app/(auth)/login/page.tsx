import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/auth-form";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  auth_failed:
    "That link didn’t work or has expired. Try signing in, or create a new account.",
  reset_failed:
    "That password reset link didn’t work or has expired. Request a new one.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; reset?: string }>;
}) {
  const params = await searchParams;
  const initialError = params.error ? (ERRORS[params.error] ?? null) : null;

  return <AuthForm mode="login" initialError={initialError} />;
}
