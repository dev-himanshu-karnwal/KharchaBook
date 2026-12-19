import type { Metadata } from "next";
import { createClient, getAuthClaims } from "@/utils/supabase/server";
import { SettingsClient } from "@/components/settings/settings-client";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const supabase = await createClient();
  const claims = await getAuthClaims(supabase);
  // created_at isn't in the JWT; one Auth call is fine on this rarely-visited page.
  const { data } = await supabase.auth.getUser();

  return (
    <SettingsClient
      email={data.user?.email ?? claims?.email ?? null}
      createdAt={data.user?.created_at ?? null}
    />
  );
}
