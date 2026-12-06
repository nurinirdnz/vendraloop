# Notifications: how they work and how to switch them on

Alerts tell an owner when something needs attention. They show under the bell in the app header,
on the Alerts page (`/notifications`), and, if the owner turns it on, as phone alerts (Web Push).

## How an alert is made

```text
Event (stock save, QR report, repair found, approval waiting)
  -> database trigger (same transaction as the event)
  -> public.create_notification  -> notifications row
       -> Supabase Realtime -> bell count and lists update at once
       -> push_status = 'pending' (only if phone alerts are on)
            -> scheduler calls POST /api/v1/notifications/push/dispatch every minute
            -> backend sends Web Push to each saved browser -> service worker shows it
            -> tap opens the right page (action_url)
```

Everything is in `supabase/migrations/202612050006_notifications.sql`, `backend/app/notifications/`,
`apps/web/src/features/notifications/`, `apps/web/src/lib/notifications.ts`, `apps/web/src/lib/push.ts`
and `apps/web/public/sw.js`.

### Events and rules

| Event | Kind | Urgency | Phone alert |
| :--- | :--- | :--- | :--- |
| Slot goes from Healthy to Low (at or below 30% of capacity) | `low_stock` | high | yes |
| Slot reaches 0 | `out_of_stock` | critical | yes, even in quiet hours |
| Customer QR report: machine not working / paid but got nothing | `customer_report` | critical | yes, even in quiet hours |
| Customer QR report: item stuck / expired or damaged | `customer_report` | high | yes |
| Customer QR report: other message | `customer_report` | info | no (app only) |
| Repair problem found from an audit file (backend) | `maintenance` | by problem severity | high and critical only |
| Order or plan waiting for approval (`approvals.status = 'pending'`) | `approval` | high | yes |

- **No repeats:** only a change for the worse creates an alert. Saving the same stock again, or a
  scheduled re-check, adds nothing. One open alert per event key (`dedup_key`) is allowed, so a retried
  save cannot create two.
- **Fixed:** refilling above Low, marking a customer report done, closing a repair problem or deciding an
  approval marks the alert resolved ("Fixed" badge). Reading an alert never marks the problem fixed, and an
  alert never approves anything.
- **Repair problems the owner types in themselves** do not alert them: they already know.
- **Customer report bursts:** each report shows in the app, but the phone buzzes at most once per machine
  per 30 minutes. The hourly limit of 10 reports per machine still applies.
- **Customer details stay off the lock screen:** a report's note and phone number are never put in alert text.
- **Quiet hours** (Malaysia time): important alerts wait until quiet hours end; urgent ones still go at once.
- **Phone alert retries:** a busy push service is retried after 1, 2, 4 and 8 minutes, then given up.
  Browsers that unsubscribed (404/410) are deleted. The backend only contacts known push services
  (Google, Mozilla, Apple, Microsoft), never an address a user made up.
- A failure while creating an alert never undoes the save or report behind it (a warning is logged in Postgres).

### Not built (no reliable event yet)

- **Restock recommendations** and **weekly business insights**: the forecast is worked out when a page
  asks for it and is not saved anywhere, so there is no event to alert on. Making one would need the
  backend to save recommendations on a schedule first.
- **Email and WhatsApp alerts**: not built; the settings do not show switches for them.

### iPhone

iPhone (iOS 16.4 or newer) only shows web alerts for sites added to the Home Screen. VendraLoop has a web
app manifest (`apps/web/public/manifest.webmanifest`) and icons (`apps/web/public/icons/`), so an owner can
tap **Share, Add to Home Screen**, open VendraLoop from the new icon, and turn on phone alerts in Settings.
In Safari itself the Settings card explains this instead of showing the button. Not yet tried on a real iPhone.

## Switch it on (production)

Nothing below has been done yet. Do it in this order.

### 1. Supabase (database)

1. Open the Supabase project **vendraloop-prod**, then **SQL Editor**, and run the whole of
   `supabase/migrations/202612050006_notifications.sql`. It only adds tables, functions and triggers; it
   changes no existing row. Run it once (it is safe to run again).
2. Check **Database, Publications, supabase_realtime**: `notifications` should be listed. (The migration
   adds it.) If it is missing, turn it on there.
3. Nothing else: existing owners start with phone alerts off and get in-app alerts from now on.
   Older events do not create alerts.

### 2. Make a VAPID key pair (once)

```bash
cd backend
.venv/Scripts/python.exe -c "import base64; from cryptography.hazmat.primitives import serialization; from py_vapid import Vapid01; v=Vapid01(); v.generate_keys(); b=lambda x: base64.urlsafe_b64encode(x).decode().rstrip('='); print('VAPID_PRIVATE_KEY=' + b(v.private_key.private_numbers().private_value.to_bytes(32,'big'))); print('VITE_VAPID_PUBLIC_KEY=' + b(v.public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)))"
```

Keep the private key secret (Render only). Changing the pair later means every owner has to turn
phone alerts on again.

### 3. Render (backend)

Set in the Render Dashboard (`render.yaml` lists them):

| Variable | Value |
| :--- | :--- |
| `VAPID_PRIVATE_KEY` | private key from step 2 |
| `VAPID_SUBJECT` | `mailto:` + a team email (push services use it to reach you) |
| `PUSH_DISPATCH_SECRET` | long random text, e.g. from `python -c "import secrets; print(secrets.token_urlsafe(32))"` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | already set |
| `ALLOWED_ORIGINS` | unchanged (the dispatch call comes from the scheduler, not a browser) |

Render redeploys with the new `pywebpush` package from `requirements.txt`.

### 4. Vercel (web app)

| Variable | Value |
| :--- | :--- |
| `VITE_VAPID_PUBLIC_KEY` | public key from step 2 (safe to be public) |
| `VITE_PUBLIC_APP_URL` | `https://vendraloop.vercel.app` (address printed on QR stickers) |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE_URL` | already set |

Vite puts these into the build, so **redeploy** after changing them.

### 5. Scheduler (cron-job.org, already used to keep Render awake)

Add a job:

- URL: `https://vendraloop-backend.onrender.com/api/v1/notifications/push/dispatch`
- Method: `POST`, every 1 minute
- Header: `X-Dispatch-Secret: <PUSH_DISPATCH_SECRET>`

It answers with counts, e.g. `{"claimed":1,"sent":1,...}`. `503 PUSH_NOT_CONFIGURED` means a Render variable
is missing; `401` means the header is wrong. Phone alerts can take up to a minute. For faster alerts you can
also add a Supabase **Database Webhook** (Database, Webhooks) on `notifications` INSERT that calls the same
URL with the same header; both can run together because the database hands each alert to one sender only.

### 6. Check it works

1. Sign in on Android Chrome or a computer (not the demo account), open **Settings, Alerts**, press
   **Turn on phone alerts** and allow.
2. Lower one slot's stock below 30% and save: the bell count goes up without a refresh.
3. Within a minute a phone alert arrives; tapping it opens the machine on the Machines page.
4. Scan a machine's QR sticker on another phone and send "Paid but got nothing": an urgent alert arrives.

## Environment variable checklist

| Where | Variable | Secret? |
| :--- | :--- | :--- |
| Vercel | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | no (public by design) |
| Vercel | `VITE_VAPID_PUBLIC_KEY` | no |
| Vercel | `VITE_PUBLIC_APP_URL` | no |
| Vercel | `VITE_API_BASE_URL` | no |
| Render | `SUPABASE_URL` | no |
| Render | `SUPABASE_SERVICE_ROLE_KEY` | **yes** |
| Render | `VAPID_PRIVATE_KEY` | **yes** |
| Render | `VAPID_SUBJECT` | no |
| Render | `PUSH_DISPATCH_SECRET` | **yes** (also in the cron-job.org header) |
| Render | `ALLOWED_ORIGINS` | no |
