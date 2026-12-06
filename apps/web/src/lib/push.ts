import { getFrontendEnv } from "./env";
import { getSupabaseClient } from "./supabase";

/*
 * Phone alerts (Web Push) for this browser. The browser asks the owner for
 * permission only after they press "Turn on phone alerts". The subscription is
 * saved with `save_push_subscription`, which ties it to whoever is signed in.
 * The backend sends the alerts (backend/app/notifications/); the service worker
 * (public/sw.js) shows them and opens the right page when tapped.
 */

/** Where the service worker file is served (apps/web/public/sw.js). */
export const SERVICE_WORKER_URL = "/sw.js";

/** What this device can do about phone alerts right now. */
export type PushSupport =
  | "unsupported" // browser has no Web Push (e.g. iPhone Safari outside the Home Screen app)
  | "not_configured" // the app was built without a VAPID public key
  | "blocked" // the owner said no, or blocked notifications for the site
  | "ready"; // can be turned on

/** Works out whether phone alerts can be turned on in this browser. */
export function getPushSupport(): PushSupport {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return "unsupported";
  }
  if (!getFrontendEnv().vapidPublicKey) {
    return "not_configured";
  }
  if (Notification.permission === "denied") {
    return "blocked";
  }
  return "ready";
}

/** Turns the base64url VAPID public key into the bytes `pushManager.subscribe` needs. */
export function vapidKeyToBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = base64Url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64Url.length / 4) * 4, "=");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index);
  }
  return bytes;
}

/** Short device label shown nowhere yet but kept with the subscription (e.g. "Android phone"). */
function describeDevice(): string {
  const agent = navigator.userAgent;
  if (/iPhone|iPad/.test(agent)) return "iPhone or iPad";
  if (/Android/.test(agent)) return "Android phone";
  if (/Windows/.test(agent)) return "Windows computer";
  if (/Mac OS/.test(agent)) return "Mac";
  return "Browser";
}

/** Saves this browser's subscription for the signed-in owner. */
async function saveSubscription(subscription: PushSubscription): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Supabase is not configured.");
  }
  const json = subscription.toJSON();
  const { error } = await client.rpc("save_push_subscription", {
    p_endpoint: subscription.endpoint,
    p_p256dh: json.keys?.p256dh ?? "",
    p_auth: json.keys?.auth ?? "",
    p_device_name: describeDevice(),
  });
  if (error) {
    throw new Error(error.message);
  }
}

/** Result of pressing "Turn on phone alerts". */
export type EnablePushResult = "enabled" | "denied" | "unsupported";

/**
 * Asks for permission (call only from a button press), subscribes this browser
 * and saves it. Returns "denied" when the owner says no; the in-app alerts keep
 * working either way. Throws when saving fails.
 */
export async function enablePushOnThisDevice(): Promise<EnablePushResult> {
  if (getPushSupport() === "unsupported" || getPushSupport() === "not_configured") {
    return "unsupported";
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return "denied";
  }
  const registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL);
  await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: vapidKeyToBytes(getFrontendEnv().vapidPublicKey),
    }));
  await saveSubscription(subscription);
  return "enabled";
}

/** This browser's current subscription, if phone alerts were turned on here. */
async function currentSubscription(): Promise<PushSubscription | null> {
  if (getPushSupport() === "unsupported") {
    return null;
  }
  const registration = await navigator.serviceWorker.getRegistration(SERVICE_WORKER_URL);
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** True when this browser has phone alerts on (permission given and subscribed). */
export async function isPushOnForThisDevice(): Promise<boolean> {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") {
    return false;
  }
  return (await currentSubscription()) !== null;
}

/**
 * Stops phone alerts on this browser: unsubscribes and deletes the saved row
 * (Row-Level Security: only the owner's own). Safe to call when already off.
 * Returns how many of the owner's devices still get phone alerts.
 */
export async function disablePushOnThisDevice(): Promise<number> {
  const client = getSupabaseClient();
  const subscription = await currentSubscription();
  if (subscription) {
    const endpoint = subscription.endpoint;
    await subscription.unsubscribe();
    if (client) {
      await client.from("push_subscriptions").delete().eq("endpoint", endpoint);
    }
  }
  if (!client) {
    return 0;
  }
  const { count } = await client.from("push_subscriptions").select("id", { count: "exact", head: true });
  return count ?? 0;
}

/**
 * Re-saves this browser's subscription when the app opens. Browsers sometimes
 * renew the subscription on their own; this keeps the saved copy current, and
 * moves the device to whoever is signed in now. Never throws.
 */
export async function refreshPushSubscription(): Promise<void> {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") {
      return;
    }
    const subscription = await currentSubscription();
    if (subscription) {
      await saveSubscription(subscription);
    }
  } catch {
    // Not important enough to bother the owner: the next app open tries again.
  }
}

/**
 * Before signing out: stop this browser getting the owner's phone alerts, so the
 * next person using it does not see them. Never throws (sign-out must still work).
 */
export async function forgetPushOnThisDevice(): Promise<void> {
  try {
    await disablePushOnThisDevice();
  } catch {
    // Sign-out goes ahead; the backend also drops subscriptions the push service rejects.
  }
}
