"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestPasswordReset, setNewPassword } from "@/actions/auth";
import { runAction } from "@/lib/run-action";
import { PASSWORD_MIN_LENGTH } from "@/lib/validation";
import { toast } from "sonner";

function FormMessage({
  tone,
  children,
}: {
  tone: "error" | "success";
  children: React.ReactNode;
}) {
  const color = tone === "error" ? "var(--expense)" : "var(--income)";
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className="rounded-xl px-3 py-2 text-sm"
      style={{
        color,
        backgroundColor: `color-mix(in oklch, ${color} 12%, transparent)`,
      }}
    >
      {children}
    </p>
  );
}

export function ForgotPasswordForm() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const formData = new FormData(e.currentTarget);
    const result = await runAction(() => requestPasswordReset(formData));
    setLoading(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setSent(true);
  }

  if (sent) {
    return (
      <div className="space-y-4">
        <FormMessage tone="success">
          If an account exists for that email, a reset link is on its way. Open
          it in this browser to choose a new password.
        </FormMessage>
        <Button
          variant="outline"
          className="w-full"
          render={<Link href="/login" />}
        >
          Back to sign in
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div className="space-y-1">
        <h2 className="font-heading text-lg font-semibold">
          Reset your password
        </h2>
        <p className="text-muted-foreground text-sm">
          Enter your email and we’ll send you a link to choose a new password.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
          autoFocus
          aria-invalid={!!error}
        />
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <Button type="submit" className="w-full" size="lg" disabled={loading}>
        {loading && <Loader2 className="animate-spin" aria-hidden />}
        {loading ? "Sending…" : "Send reset link"}
      </Button>
      <p className="text-muted-foreground text-center text-sm">
        Remembered it?{" "}
        <Link
          href="/login"
          className="text-foreground font-medium underline-offset-4 hover:underline"
        >
          Sign in
        </Link>
      </p>
    </form>
  );
}

export function ResetPasswordForm({ email }: { email: string | null }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const formData = new FormData(e.currentTarget);
    const result = await runAction(() => setNewPassword(formData));
    if (!result.success) {
      setError(result.error);
      setLoading(false);
      return;
    }
    toast.success("Password updated");
    router.push("/");
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div className="space-y-1">
        <h2 className="font-heading text-lg font-semibold">
          Choose a new password
        </h2>
        {email && <p className="text-muted-foreground text-sm">For {email}</p>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">New password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          required
          minLength={PASSWORD_MIN_LENGTH}
          autoComplete="new-password"
          autoFocus
          aria-invalid={!!error}
        />
        <p className="text-muted-foreground text-xs">
          At least {PASSWORD_MIN_LENGTH} characters.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirmPassword">Confirm new password</Label>
        <Input
          id="confirmPassword"
          name="confirmPassword"
          type="password"
          required
          minLength={PASSWORD_MIN_LENGTH}
          autoComplete="new-password"
          aria-invalid={!!error}
        />
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <Button type="submit" className="w-full" size="lg" disabled={loading}>
        {loading && <Loader2 className="animate-spin" aria-hidden />}
        {loading ? "Saving…" : "Save new password"}
      </Button>
    </form>
  );
}
