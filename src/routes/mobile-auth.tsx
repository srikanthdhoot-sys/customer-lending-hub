import { createFileRoute } from "@tanstack/react-router";
import { GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { useEffect, useState } from "react";
import { z } from "zod";
import { getFirebaseAuth } from "@/lib/firebase";

const searchSchema = z.object({
  state: z.string().max(128).optional(),
});

export const Route = createFileRoute("/mobile-auth")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Sign in — Rameshwari Financiers" },
      {
        name: "description",
        content: "Sign in with Google for Rameshwari Financiers Android app.",
      },
    ],
  }),
  component: MobileAuthPage,
});

function MobileAuthPage() {
  const { state } = Route.useSearch();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [returnUrl, setReturnUrl] = useState("");

  useEffect(() => {
    if (!returnUrl) return;
    window.location.href = returnUrl;
  }, [returnUrl]);

  async function handleSignIn() {
    setBusy(true);
    setError("");
    try {
      const result = await signInWithPopup(getFirebaseAuth(), new GoogleAuthProvider());
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const idToken = credential?.idToken;
      if (!idToken) {
        throw new Error("Could not retrieve Google sign-in token. Please try again.");
      }
      const params = new URLSearchParams();
      params.set("id_token", idToken);
      if (state) params.set("state", state);
      setReturnUrl(`rameshwari://auth?${params.toString()}`);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      setError(
        code === "auth/popup-blocked"
          ? "Popup was blocked. Allow popups in your browser and tap again."
          : code === "auth/popup-closed-by-user"
            ? "Sign-in was cancelled. Tap the button below to try again."
            : err instanceof Error
              ? err.message
              : "Could not complete Google sign-in.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="bg-primary text-primary-foreground">
        <div className="mx-auto max-w-md px-4 py-5">
          <h1 className="font-display text-xl sm:text-2xl">Rameshwari Financiers</h1>
          <p className="text-sm opacity-75">Secure Google Sign-In</p>
        </div>
      </header>
      <main className="mx-auto max-w-md px-4 py-10">
        <section className="rounded-xl border bg-card p-6 text-center">
          {returnUrl ? (
            <>
              <h2 className="font-display text-xl">Signed in!</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Returning to the Rameshwari Financiers app…
              </p>
              <a
                href={returnUrl}
                className="mt-5 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
              >
                Return to App
              </a>
            </>
          ) : (
            <>
              <h2 className="font-display text-xl">Continue with Google</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Sign in here in your browser, and you’ll return straight back to the Android app
                with your cloud database synced.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSignIn()}
                className="mt-5 w-full rounded-lg bg-primary px-5 py-3 text-sm font-medium text-primary-foreground disabled:opacity-50"
              >
                {busy ? "Signing in…" : "Sign in with Google"}
              </button>
              {error && (
                <p role="alert" className="mt-4 text-sm text-destructive">
                  {error}
                </p>
              )}
            </>
          )}
        </section>
      </main>
    </div>
  );
}
