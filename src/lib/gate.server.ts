import { useSession } from "@tanstack/react-start/server";
import { createHash, timingSafeEqual } from "node:crypto";

type GateSession = { unlocked?: boolean };

// Built per call: env is injected per request. SameSite=None keeps the cookie in the preview iframe.
function sessionConfig() {
  return {
    password: process.env["SESSION_SECRET"]!,
    name: "rf-gate",
    maxAge: 60 * 60 * 24 * 30,
    cookie: { httpOnly: true, secure: true, sameSite: "none" as const, path: "/" },
  };
}

export function gateSession() {
  // TanStack Start server helper, not a React Hook.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useSession<GateSession>(sessionConfig());
}

export function passwordMatches(input: string, expected: string): boolean {
  const a = createHash("sha256").update(input, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b);
}

export async function requireUnlocked() {
  const s = await gateSession();
  if (!s.data.unlocked) throw new Error("Locked");
}

// Rows keep the original owner's id so existing records stay together.
export async function ownerId(): Promise<string> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin.from("customers").select("owner_id").limit(1);
  if (data?.[0]) return data[0].owner_id;
  const { data: u } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1 });
  const id = u?.users[0]?.id;
  if (!id) throw new Error("No owner account found");
  return id;
}
