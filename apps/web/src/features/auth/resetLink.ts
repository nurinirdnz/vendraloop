/**
 * Address keys Supabase adds when it sends someone back from a password reset
 * email: the sign-in details on success, or the error when the link has expired
 * or was already used. The same keys `@supabase/auth-js` looks for in the hash
 * or query of the address.
 */
const RESET_LINK_KEYS = ["access_token", "code", "token_hash", "error", "error_code", "error_description"];

/**
 * True when `href` holds details Supabase put there from a reset email,
 * either after `#` or after `?`. A plain address such as
 * `https://vendraloop.vercel.app/reset-password` returns false.
 */
export function hasResetLinkDetails(href: string): boolean {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return false;
  }
  const params = new URLSearchParams(url.search);
  new URLSearchParams(url.hash.replace(/^#/, "")).forEach((value, key) => params.set(key, value));
  return RESET_LINK_KEYS.some((key) => params.has(key));
}

/**
 * Taken once when the app loads, before Supabase reads the reset details and
 * removes them from the address bar. Later checks would only see the tidied address.
 */
const OPENED_FROM_RESET_LINK = typeof window !== "undefined" && hasResetLinkDetails(window.location.href);

/** True when this visit started from a password reset email link (working, expired or used). */
export function openedFromResetLink(): boolean {
  return OPENED_FROM_RESET_LINK;
}
