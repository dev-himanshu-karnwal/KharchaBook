import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="app-atmosphere flex min-h-screen items-center justify-center px-4">
      <div className="surface-panel w-full max-w-md space-y-4 p-8 text-center">
        <p className="text-muted-foreground text-[11px] font-semibold tracking-[0.18em] uppercase">
          Error 404
        </p>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          This page doesn’t exist
        </h1>
        <p className="text-muted-foreground text-sm">
          The link may be old, or the address was typed wrong. Your data is
          safe.
        </p>
        <div className="flex justify-center gap-2 pt-2">
          <Button render={<Link href="/" />}>Go to Home</Button>
          <Button variant="outline" render={<Link href="/transactions" />}>
            Open activity
          </Button>
        </div>
      </div>
    </div>
  );
}
