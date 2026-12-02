"use client";

// Single-device sign-in.
// - Right after sign-in, claims the account for this device (the backend signs out any other device).
// - If this device gets signed out because another device took over, blurs the page and explains why.
//   That can be noticed two ways:
//     1. an API call returns "session_replaced" (the backend rejected this session): show the
//        notice, and sign out when the user clicks OK;
//     2. Clerk itself signs this page out first (the session was revoked). Then we ask the
//        backend whether the session we last had was replaced, using the id saved below.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth, useClerk } from "@clerk/nextjs";
import { apiFetch, SESSION_REPLACED_EVENT } from "@/lib/api";

const MESSAGE =
  "You were signed out because your account was signed in on another device.";
const LAST_SESSION_KEY = "vss:lastSessionId";
const SIGN_IN_PATH = "/sign-in";
const PUBLIC_PATHS = ["/", "/sign-in", "/sign-up"];

function readLastSession(): string | null {
  try {
    return localStorage.getItem(LAST_SESSION_KEY);
  } catch {
    return null;
  }
}

function writeLastSession(sessionId: string | null) {
  try {
    if (sessionId) localStorage.setItem(LAST_SESSION_KEY, sessionId);
    else localStorage.removeItem(LAST_SESSION_KEY);
  } catch {
    // Storage unavailable (e.g. blocked); the notice just won't show in case 2.
  }
}

function isPublicPath(pathname: string) {
  return PUBLIC_PATHS.some((p) => pathname === p || (p !== "/" && pathname.startsWith(p + "/")));
}

// "signOut": still signed in here, sign out when the user clicks OK (case 1).
// "dismiss": already signed out, just close the notice (case 2).
type Notice = "signOut" | "dismiss" | null;

export default function SessionGuard() {
  const { isLoaded, isSignedIn, sessionId, getToken } = useAuth();
  const { signOut } = useClerk();
  const router = useRouter();
  const [notice, setNotice] = useState<Notice>(null);
  const claimedSessionId = useRef<string | null>(null);
  const okButton = useRef<HTMLButtonElement>(null);

  // Signed in: remember this session and claim the account once per session.
  useEffect(() => {
    if (!isLoaded || !isSignedIn || !sessionId) return;
    writeLastSession(sessionId);
    if (claimedSessionId.current === sessionId) return;
    claimedSessionId.current = sessionId;

    apiFetch("/api/session/claim", { method: "POST" }, getToken).catch(() => {
      // Network error: the next API call will claim the session instead.
      claimedSessionId.current = null;
    });
  }, [isLoaded, isSignedIn, sessionId, getToken]);

  // Signed out: if we had a session before, ask whether another device replaced it.
  useEffect(() => {
    if (!isLoaded || isSignedIn) return;
    const lastSessionId = readLastSession();
    if (!lastSessionId) return;
    writeLastSession(null); // check once, then forget it
    claimedSessionId.current = null;

    apiFetch(`/api/session/status/${encodeURIComponent(lastSessionId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (body?.replaced) setNotice((n) => n ?? "dismiss");
      })
      .catch(() => {
        // Can't reach the backend; skip the notice.
      });
  }, [isLoaded, isSignedIn]);

  // An API call reported this session was replaced: show the notice.
  useEffect(() => {
    const onReplaced = () => {
      writeLastSession(null); // already explained; don't show it again after sign-out
      setNotice("signOut");
    };

    window.addEventListener(SESSION_REPLACED_EVENT, onReplaced);
    return () => window.removeEventListener(SESSION_REPLACED_EVENT, onReplaced);
  }, []);

  // Put keyboard focus on the button when the notice opens.
  useEffect(() => {
    if (notice) okButton.current?.focus();
  }, [notice]);

  const handleOk = async () => {
    if (notice === "signOut") {
      await signOut({ redirectUrl: SIGN_IN_PATH });
      setNotice(null);
      return;
    }
    setNotice(null);
    if (!isPublicPath(window.location.pathname)) router.push(SIGN_IN_PATH);
  };

  if (!notice) return null;

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-md"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="session-replaced-title"
      aria-describedby="session-replaced-message"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl">
        <h2 id="session-replaced-title" className="text-lg font-semibold text-slate-900">
          Signed out
        </h2>
        <p id="session-replaced-message" className="mt-2 text-sm text-slate-600">
          {MESSAGE}
        </p>
        <button
          ref={okButton}
          type="button"
          onClick={handleOk}
          className="mt-5 rounded-full bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white transition-all hover:bg-violet-500 active:scale-95"
        >
          OK
        </button>
      </div>
    </div>
  );
}
