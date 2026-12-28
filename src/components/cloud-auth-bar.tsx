import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, HardDrive, LogOut, RefreshCw } from "lucide-react";
import { useState, type ReactNode } from "react";
import { mergeLedgerIntoCloud } from "@/lib/cloud-ledger";
import { getLedger } from "@/lib/device-ledger";
import { useFirebaseAuth } from "@/lib/firebase-auth";

export function CloudAuthBar({
  children,
  defaultExpanded = false,
}: {
  children?: ReactNode;
  defaultExpanded?: boolean;
}) {
  const {
    user,
    ready,
    busy,
    error,
    isAndroidApp,
    standaloneUrl,
    needsExternalBrowser,
    signInWithGoogle,
    signOutUser,
    clearError,
  } = useFirebaseAuth();
  const qc = useQueryClient();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncNotice, setSyncNotice] = useState("");
  const [syncError, setSyncError] = useState("");

  async function handleSyncLocal() {
    if (!user) return;
    setSyncBusy(true);
    setSyncNotice("");
    setSyncError("");
    try {
      const local = await getLedger();
      const totalLocal =
        local.firms.length + local.customers.length + local.loans.length + local.repayments.length;
      if (totalLocal === 0) {
        setSyncNotice("No local device records to sync.");
        return;
      }
      const res = await mergeLedgerIntoCloud(user.uid, local);
      const added = res.firmsAdded + res.customersAdded + res.loansAdded + res.repaymentsAdded;
      setSyncNotice(
        added > 0
          ? `Synced ${res.firmsAdded} firm(s), ${res.customersAdded} customer(s), ${res.loansAdded} loan(s), ${res.repaymentsAdded} payment(s) to cloud.`
          : "All local records are already synced to the cloud.",
      );
      await qc.invalidateQueries({ queryKey: ["ledger"] });
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : "Could not sync local records to cloud.");
    } finally {
      setSyncBusy(false);
    }
  }

  const displayError = error || syncError;

  return (
    <section className="rounded-2xl border border-border/80 bg-card shadow-sm">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {user ? (
            <>
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full bg-emerald-600 ring-4 ring-emerald-600/15"
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-foreground sm:text-sm">
                  {user.email ?? user.displayName ?? "Google account"}
                </p>
                <p className="text-[11px] leading-tight text-muted-foreground">
                  Cloud synced · Private ledger
                </p>
              </div>
            </>
          ) : (
            <>
              <span
                aria-hidden="true"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
              >
                <HardDrive className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-foreground sm:text-sm">
                  Local device mode
                </p>
                <p className="truncate text-[11px] leading-tight text-muted-foreground">
                  {isAndroidApp ? "Sign in to sync across devices" : "Not synced to cloud"}
                </p>
              </div>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!user && (
            <button
              type="button"
              disabled={!ready || busy}
              onClick={() => void signInWithGoogle()}
              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 sm:text-sm"
            >
              {busy ? "Signing in…" : "Sign in"}
            </button>
          )}
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            {user ? "Manage" : "Backup"}
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
            )}
          </button>
        </div>
      </div>

      {!user && !isAndroidApp && needsExternalBrowser && standaloneUrl && (
        <div className="border-t px-3.5 py-2 sm:px-4">
          <a
            href={standaloneUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-medium text-primary underline"
          >
            Open in Browser to Sign In
          </a>
        </div>
      )}

      {syncNotice && (
        <p role="status" className="border-t bg-primary/5 px-3.5 py-2 text-xs text-primary sm:px-4">
          {syncNotice}
        </p>
      )}
      {displayError && (
        <div className="flex items-center justify-between gap-2 border-t bg-destructive/5 px-3.5 py-2 sm:px-4">
          <p role="alert" className="text-xs text-destructive">
            {displayError}
          </p>
          <button
            type="button"
            onClick={() => {
              clearError();
              setSyncError("");
            }}
            className="shrink-0 text-xs text-muted-foreground underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {expanded && (
        <div className="space-y-3 border-t bg-muted/35 px-3.5 py-3 text-xs sm:px-4">
          {user ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={syncBusy}
                onClick={() => void handleSyncLocal()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-input bg-card px-3 py-2 text-xs font-medium transition-colors hover:bg-muted disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncBusy ? "animate-spin" : ""}`} />
                {syncBusy ? "Syncing…" : "Sync local to cloud"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void signOutUser()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-input bg-card px-3 py-2 text-xs font-medium text-destructive transition-colors hover:bg-destructive/5 disabled:opacity-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </div>
          ) : (
            <p className="leading-relaxed text-muted-foreground">
              Saved only on this device until you sign in. Backups include all three firms — keep
              copies private.
            </p>
          )}
          {children}
        </div>
      )}
    </section>
  );
}
