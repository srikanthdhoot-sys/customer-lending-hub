import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { unlockApp } from "@/lib/ledger.functions";

export const Route = createFileRoute("/unlock")({
  head: () => ({
    meta: [
      { title: "Enter password — Rameshwari Financiers" },
      { name: "description", content: "Private loan ledger." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Unlock,
});

function Unlock() {
  const router = useRouter();
  const unlock = useServerFn(unlockApp);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const password = String(new FormData(e.currentTarget).get("password") ?? "");
    const { ok } = await unlock({ data: { password } });
    setBusy(false);
    if (ok) await router.navigate({ to: "/dashboard" });
    else setError(true);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <form onSubmit={onSubmit} className="w-full max-w-sm rounded-2xl border bg-card p-8 shadow-sm">
        <h1 className="font-display text-3xl text-primary">Rameshwari Financiers</h1>
        <p className="mt-1 text-sm text-muted-foreground">Enter your password to open the ledger.</p>
        <label className="mt-6 block text-sm">Password
          <input name="password" type="password" required autoFocus autoComplete="current-password"
            className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" />
        </label>
        {error && <p className="mt-2 text-sm text-destructive">Incorrect password</p>}
        <button disabled={busy} className="mt-5 w-full rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">
          {busy ? "Opening…" : "Open"}
        </button>
      </form>
    </div>
  );
}
