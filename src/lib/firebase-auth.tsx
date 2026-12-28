import { useQueryClient } from "@tanstack/react-query";
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { getFirebaseAuth } from "./firebase";

declare global {
  interface Window {
    AndroidApp?: {
      startGoogleSignIn?: () => void;
    };
    __rfCompleteNativeGoogleSignIn?: (idToken: string) => Promise<void>;
    __rfNativeAuthError?: (message: string) => void;
  }
}

type AuthContextValue = {
  user: User | null;
  ready: boolean;
  busy: boolean;
  error: string;
  isAndroidApp: boolean;
  standaloneUrl: string | null;
  needsExternalBrowser: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  clearError: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const FALLBACK_POPUP_CODES = new Set([
  "auth/popup-blocked",
  "auth/popup-closed-by-user",
  "auth/cancelled-popup-request",
  "auth/unauthorized-domain",
]);

export function FirebaseAuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [isAndroidApp, setIsAndroidApp] = useState(false);
  const [standaloneUrl, setStandaloneUrl] = useState<string | null>(null);
  const [needsExternalBrowser, setNeedsExternalBrowser] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const inApk = Boolean(window.AndroidApp?.startGoogleSignIn);
    setIsAndroidApp(inApk);

    const url = new URL(window.location.href);
    if (url.hostname === "127.0.0.1") {
      url.hostname = "localhost";
      setStandaloneUrl(url.toString());
    } else {
      setStandaloneUrl(window.location.href);
    }
    try {
      if (!inApk && window.self !== window.top) setNeedsExternalBrowser(true);
    } catch {
      if (!inApk) setNeedsExternalBrowser(true);
    }

    const auth = getFirebaseAuth();
    let previousUid: string | null = null;
    const unsub = onAuthStateChanged(auth, (next) => {
      setUser(next);
      setReady(true);
      const nextUid = next?.uid ?? null;
      if (previousUid !== nextUid) {
        previousUid = nextUid;
        void qc.invalidateQueries({ queryKey: ["ledger"] });
      }
    });

    window.__rfCompleteNativeGoogleSignIn = async (idToken: string) => {
      setBusy(true);
      setError("");
      try {
        const cred = GoogleAuthProvider.credential(idToken);
        await signInWithCredential(auth, cred);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not complete Google sign-in.");
      } finally {
        setBusy(false);
      }
    };
    window.__rfNativeAuthError = (message: string) => {
      setBusy(false);
      setError(message || "Google sign-in did not complete.");
    };

    return () => {
      unsub();
      delete window.__rfCompleteNativeGoogleSignIn;
      delete window.__rfNativeAuthError;
    };
  }, [qc]);

  async function signInWithGoogle() {
    if (typeof window === "undefined") return;
    if (window.AndroidApp?.startGoogleSignIn) {
      setBusy(true);
      setError("");
      window.AndroidApp.startGoogleSignIn();
      // Release busy state if the user switches back without finishing sign-in.
      setTimeout(() => setBusy(false), 15_000);
      return;
    }
    const url = new URL(window.location.href);
    if (url.hostname === "127.0.0.1") {
      url.hostname = "localhost";
      window.location.replace(url.toString());
      return;
    }
    setBusy(true);
    setError("");
    try {
      await signInWithPopup(getFirebaseAuth(), new GoogleAuthProvider());
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      if (FALLBACK_POPUP_CODES.has(code)) {
        setNeedsExternalBrowser(true);
      }
      setError(
        code === "auth/unauthorized-domain"
          ? "This domain is not yet authorized for Google Sign-In. Open the deployed URL or try again in ~60 seconds."
          : code === "auth/popup-blocked"
            ? "Sign-in popup was blocked. Allow popups or open the app in a browser tab."
            : code === "auth/popup-closed-by-user"
              ? "Sign-in popup was closed before completing."
              : err instanceof Error
                ? err.message
                : "Could not sign in with Google.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function signOutUser() {
    setBusy(true);
    setError("");
    try {
      await signOut(getFirebaseAuth());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign out.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        ready,
        busy,
        error,
        isAndroidApp,
        standaloneUrl,
        needsExternalBrowser,
        signInWithGoogle,
        signOutUser,
        clearError: () => setError(""),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useFirebaseAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    return {
      user: null,
      ready: true,
      busy: false,
      error: "",
      isAndroidApp: false,
      standaloneUrl: null,
      needsExternalBrowser: false,
      signInWithGoogle: async () => {},
      signOutUser: async () => {},
      clearError: () => {},
    };
  }
  return ctx;
}
