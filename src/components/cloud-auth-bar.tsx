import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { mergeLedgerIntoCloud } from "@/lib/cloud-ledger";
import { getLedger } from "@/lib/device-ledger";
import { firebaseProjectId, firestoreDatabaseId } from "@/lib/firebase";
import { useFirebaseAuth } from "@/lib/firebase-auth";

export function CloudAuthBar() {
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
          ? `Synced to cloud: ${res.firmsAdded} firm(s), ${res.customersAdded} customer(s), ${res.loansAdded} loan(s), ${res.repaymentsAdded} payment(s).`
          : "All local records are already in your cloud database.",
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
    <section className="mb-4 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          {user ? (
            <>
              <p className="text-sm font-medium">
                Cloud database active ·{" "}
                <span className="text-primary">
                  {user.email ?? user.displayName ?? "Signed in"}
                </span>
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Synced privately to your Google account ({firebaseProjectId} / {firestoreDatabaseId}
                ).
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-medium">Local device mode</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {isAndroidApp
                  ? "Sign in with Google (opens your browser briefly and returns here automatically) to sync your records in the cloud."
                  : "Sign in with Google to save and sync your firms, customers, loans, and reports in the cloud database."}
              </p>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user ? (
            <>
              <button
                type="button"
                disabled={syncBusy}
                onClick={() => void handleSyncLocal()}
                className="rounded-lg border border-input bg-card px-3 py-1.5 text-xs font-medium disabled:opacity-50"
              >
                {syncBusy ? "Syncing…" : "Sync local data to cloud"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void signOutUser()}
                className="rounded-lg border border-input bg-card px-3 py-1.5 text-xs font-medium disabled:opacity-50"
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={!ready || busy}
                onClick={() => void signInWithGoogle()}
                className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
              >
                {busy ? "Signing in…" : "Sign in with Google"}
              </button>
              {!isAndroidApp && needsExternalBrowser && standaloneUrl && (
                <a
                  href={standaloneUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg border border-input bg-card px-3 py-2 text-xs font-medium underline"
                >
                  Open in Browser to Sign In
                </a>
              )}
            </>
          )}
        </div>
      </div>

      {syncNotice && (
        <p role="status" className="mt-2 text-xs text-primary">
          {syncNotice}
        </p>
      )}
      {displayError && (
        <div className="mt-2 flex items-center justify-between gap-2">
          <p role="alert" className="text-xs text-destructive">
            {displayError}
          </p>
          <button
            type="button"
            onClick={() => {
              clearError();
              setSyncError("");
            }}
            className="text-xs text-muted-foreground underline"
          >
            Dismiss
          </button>
        </div>
      )}
    </section>
  );
}
