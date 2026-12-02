// src/lib/api.ts
// Centralized API client for calling the .NET backend with Clerk auth tokens.

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5150";

/**
 * Fetches from the .NET backend with an optional Clerk auth token.
 * Use for all backend API calls.
 */
export async function apiFetch(
  path: string,
  options: RequestInit = {},
  getToken?: () => Promise<string | null>
): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };

  if (getToken) {
    const token = await getToken();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }

  const res = await fetch(`${BACKEND_URL}${path}`, {
    ...options,
    headers,
  });

  // The account was signed in on another device: tell SessionGuard to sign this one out.
  if (res.status === 401 && typeof window !== "undefined") {
    const body = await res.clone().json().catch(() => null);
    if (body?.code === SESSION_REPLACED_CODE) {
      window.dispatchEvent(new CustomEvent(SESSION_REPLACED_EVENT, { detail: body.error }));
    }
  }

  return res;
}

// Must match SingleSessionMiddleware.ReplacedCode in the backend.
export const SESSION_REPLACED_CODE = "session_replaced";
export const SESSION_REPLACED_EVENT = "vss:session-replaced";