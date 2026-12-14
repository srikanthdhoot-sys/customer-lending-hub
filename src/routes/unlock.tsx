import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { hasDeviceLedger, setupDevice, unlockApp } from "@/lib/device-ledger";

export const Route = createFileRoute("/unlock")({
  head: () => ({
    meta: [
      { title: "Enter password — Rameshwari Financiers" },
      { name: "description", content: "Private loan ledger." },
      { property: "og:title", content: "Enter password — Rameshwari Financiers" },
      { property: "og:description", content: "Private loan ledger." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Unlock,
});

function Unlock() {
  const router = useRouter();
  const [exists, setExists] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void hasDeviceLedger().then(setExists).catch(() => setError("Device storage is unavailable. Use a normal browser window and allow site storage."));
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const values = new FormData(e.currentTarget);
    const password = String(values.get("password") ?? "");
    try {
      if (!exists) {
        if (password !== String(values.get("confirm") ?? "")) { setError("Passwords do not match"); return; }
        await setupDevice(password);
        setExists(true);
        await router.navigate({ to: "/dashboard" });
        return;
      }
      const { ok } = await unlockApp({ data: { password } });
      if (ok) await router.navigate({ to: "/dashboard" });
      else setError("Incorrect password");
    } catch {
      setError("Could not open device storage. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <form onSubmit={onSubmit} className="w-full max-w-sm rounded-2xl border bg-card p-8 shadow-sm">
        <h1 className="font-display text-3xl text-primary">Rameshwari Financiers</h1>
        <p className="mt-1 text-sm text-muted-foreground">{exists === null ? "Checking device storage…" : exists ? "Enter your device password to open the ledger." : "Create a password to encrypt a new ledger on this device (at least 8 characters)."}</p>
        <p className="mt-3 text-xs text-muted-foreground">Records stay only in this browser on this device. Save backups: clearing site data or losing this device can erase them. Keep your password safe; it cannot be recovered.</p>
        {exists === false && <p className="mt-3 text-xs text-muted-foreground">This is a new device ledger. Your previous Cloud records have not been copied or deleted.</p>}
        <label className="mt-6 block text-sm">Password
          <input name="password" type="password" required autoFocus autoComplete="current-password"
            minLength={exists === false ? 8 : undefined} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" />
        </label>
        {exists === false && <label className="mt-3 block text-sm">Confirm password<input name="confirm" type="password" required minLength={8} autoComplete="new-password" className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" /></label>}
        {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
        <button disabled={busy || exists === null} className="mt-5 w-full rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">
          {busy ? "Opening…" : exists === false ? "Create device ledger" : "Open"}
        </button>
      </form>
    </div>
  );
}
