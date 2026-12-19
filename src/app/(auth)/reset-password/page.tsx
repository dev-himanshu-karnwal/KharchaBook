import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ResetPasswordForm } from "@/components/auth/password-reset-forms";
import { createClient, getAuthClaims } from "@/utils/supabase/server";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage() {
  // The reset link signs the user in via /auth/callback before landing here.
  const supabase = await createClient();
  const user = await getAuthClaims(supabase);
  if (!user) redirect("/login?error=reset_failed");

  return <ResetPasswordForm email={user.email} />;
}
