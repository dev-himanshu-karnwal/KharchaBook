import { createClient } from "@/utils/supabase/server";
import { safeRedirectPath } from "@/lib/validation";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  // Only same-site paths: `next=@evil.com` or `//evil.com` would otherwise
  // turn the redirect into a jump to another site.
  const next = safeRedirectPath(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(new URL(next, origin));
    }
  }

  const failed = new URL("/login", origin);
  failed.searchParams.set(
    "error",
    next === "/reset-password" ? "reset_failed" : "auth_failed"
  );
  return NextResponse.redirect(failed);
}
