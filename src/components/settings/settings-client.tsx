"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/v2/page-header";
import { ThemeToggle } from "@/components/settings/theme-toggle";
import {
  changeEmail,
  changePassword,
  deleteMyAccount,
  logoutEverywhere,
} from "@/actions/auth";
import { runAction } from "@/lib/run-action";
import { PAGE_META } from "@/lib/nav";
import { PASSWORD_MIN_LENGTH } from "@/lib/validation";
import type { ActionResult } from "@/lib/types";
import { formatDate } from "@/lib/utils";

function Panel({
  title,
  description,
  children,
  tone,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  tone?: "danger";
}) {
  return (
    <section
      className="surface-panel space-y-4 p-5"
      style={
        tone === "danger"
          ? {
              borderColor:
                "color-mix(in oklch, var(--expense) 35%, transparent)",
            }
          : undefined
      }
    >
      <div className="space-y-1">
        <h2 className="font-heading text-base font-semibold tracking-tight">
          {title}
        </h2>
        {description && (
          <p className="text-muted-foreground text-sm">{description}</p>
        )}
      </div>
      {children}
    </section>
  );
}

function useFormAction(
  action: (formData: FormData) => Promise<ActionResult>,
  onSuccess: (form: HTMLFormElement) => void
) {
  const [loading, setLoading] = useState(false);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setLoading(true);
    const formData = new FormData(form);
    const result = await runAction(() => action(formData));
    setLoading(false);
    if (result.success) onSuccess(form);
    else toast.error(result.error);
  }
  return { loading, onSubmit };
}

export function SettingsClient({
  email,
  createdAt,
}: {
  email: string | null;
  createdAt: string | null;
}) {
  const router = useRouter();
  const meta = PAGE_META["/settings"];
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const emailForm = useFormAction(changeEmail, (form) => {
    form.reset();
    toast.success("Check both your old and new inbox to confirm the change.");
  });

  const passwordForm = useFormAction(changePassword, (form) => {
    form.reset();
    toast.success("Password changed");
  });

  const deleteForm = useFormAction(deleteMyAccount, () => {
    toast.success("Your account has been deleted");
    router.push("/login");
    router.refresh();
  });

  async function handleSignOutEverywhere() {
    setSigningOut(true);
    const result = await runAction(() => logoutEverywhere());
    setSigningOut(false);
    if (!result.success) {
      toast.error(result.error);
      return;
    }
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title={meta.title}
        subtitle={meta.subtitle}
        className="mb-0"
      />

      <Panel title="Profile">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground text-xs">Email</dt>
            <dd className="font-medium break-all">{email ?? "—"}</dd>
          </div>
          {createdAt && (
            <div>
              <dt className="text-muted-foreground text-xs">Member since</dt>
              <dd className="font-medium">{formatDate(createdAt)}</dd>
            </div>
          )}
        </dl>
        <form
          onSubmit={emailForm.onSubmit}
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
        >
          <div className="flex-1 space-y-2">
            <Label htmlFor="newEmail">Change email</Label>
            <Input
              id="newEmail"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="new@example.com"
              required
            />
          </div>
          <Button type="submit" variant="outline" disabled={emailForm.loading}>
            {emailForm.loading && <Loader2 className="animate-spin" />}
            Update email
          </Button>
        </form>
      </Panel>

      <Panel
        title="Password"
        description={`Use at least ${PASSWORD_MIN_LENGTH} characters.`}
      >
        <form onSubmit={passwordForm.onSubmit} className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="currentPassword">Current password</Label>
            <Input
              id="currentPassword"
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="password">New password</Label>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={PASSWORD_MIN_LENGTH}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirmPassword">Confirm new password</Label>
              <Input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                minLength={PASSWORD_MIN_LENGTH}
                required
              />
            </div>
          </div>
          <Button type="submit" disabled={passwordForm.loading}>
            {passwordForm.loading && <Loader2 className="animate-spin" />}
            Change password
          </Button>
        </form>
      </Panel>

      <Panel title="Appearance" description="Follow your device, or pick one.">
        <ThemeToggle />
      </Panel>

      <Panel
        title="Sessions"
        description="Sign out on this browser and every other device, e.g. if you lost a phone."
      >
        <Button
          variant="outline"
          onClick={handleSignOutEverywhere}
          disabled={signingOut}
        >
          {signingOut && <Loader2 className="animate-spin" />}
          Sign out everywhere
        </Button>
      </Panel>

      <Panel
        title="Delete account"
        description="Permanently delete your account and every account, transaction, loan, budget and category in it. This can’t be undone."
        tone="danger"
      >
        <Button variant="destructive" onClick={() => setDeleteOpen(true)}>
          Delete my account
        </Button>
      </Panel>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete your account?</DialogTitle>
            <DialogDescription>
              All your data is removed immediately and can’t be recovered. Type
              DELETE to confirm.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={deleteForm.onSubmit} className="space-y-4">
            <Input
              name="confirmation"
              autoComplete="off"
              placeholder="DELETE"
              aria-label="Type DELETE to confirm"
              required
            />
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={() => setDeleteOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                className="flex-1"
                disabled={deleteForm.loading}
              >
                {deleteForm.loading && <Loader2 className="animate-spin" />}
                Delete forever
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
