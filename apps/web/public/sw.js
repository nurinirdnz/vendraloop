/*
 * VendraLoop service worker: phone alerts only (no offline caching).
 * The backend sends an encrypted message (backend/app/notifications/push_sender.py)
 * with { id, title, body, url, severity }. This shows it, and a tap opens
 * `url` in VendraLoop. Only pages of this site are ever opened.
 */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

/** A page inside this site, or the alerts list when the link is missing or foreign. */
function safeAppUrl(url) {
  try {
    const target = new URL(url || "/notifications", self.location.origin);
    return target.origin === self.location.origin ? target.href : new URL("/notifications", self.location.origin).href;
  } catch {
    return new URL("/notifications", self.location.origin).href;
  }
}

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = {};
  }
  const title = typeof message.title === "string" && message.title ? message.title : "VendraLoop";
  const options = {
    body: typeof message.body === "string" ? message.body : "",
    // App icon beside the alert. (No badge: Android shows a coloured badge as a plain square.)
    icon: "/icons/icon-192.png",
    // Same alert sent twice (a retry) replaces itself instead of stacking.
    tag: typeof message.id === "string" ? message.id : undefined,
    requireInteraction: message.severity === "critical",
    data: { url: safeAppUrl(message.url) },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = safeAppUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          return client.navigate(url).then((opened) => (opened || client).focus());
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
