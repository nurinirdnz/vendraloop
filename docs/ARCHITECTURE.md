# VendraLoop — System Architecture & Design Reference

> Single source of truth for VendraLoop's system architecture, UI design system, database schema, AI/ML & Newsvendor math, backend operations, locked REST API contracts, and the three signature Shah Alam demo flows.

---

## 1. Product Vision & Locked Tech Stack

**VendraLoop** is a hardware-free, mobile-first, bilingual (**English / Bahasa Melayu**) vending machine management and decision-support SaaS for Malaysian vending machine owners (Team `6bytestech`, UiTM — ILMUcode: Jom Bina Hackathon).

- **Simple Mode (1 Machine — Default):** 30-second phone Visual Slot Grid (`+ / -`, *"Ran empty earlier?"* flag, 1-tap health issue report, "Change" on each item to fix its name, prices or capacity), **Complete refill** (enter what was left and what was really put in, starting from the restock plan's suggestion; one save records the sale and the refill, then the app asks, never forces, to lower a slot's capacity when it was full with fewer items), Home **Next Visit** card, Auto Shopping & Car-Boot Packing List with **1-Tap Share to WhatsApp** and slow-mover swap tips.
- **Fleet Mode (2–20+ Machines — Reusable Scale):** Multi-owner Supabase Auth + RLS, real EVA-DTS `.DEX`/CSV audit file upload, Shah Alam interactive Leaflet route map combining refills + early preventive repairs, warehouse scarcity allocation, Tier-1 (`<= RM 350` auto) vs. Tier-2 (1-click owner approval) workflow with immutable audit logs, and live Model Transparency & Insights dashboard.

### Locked Stack & Exclusions
- **Frontend (`apps/web/`):** React 19, TypeScript, Vite, Tailwind CSS v4 (`@theme`), React Router v7, `@supabase/supabase-js`, Lucide icons, Leaflet, Recharts. Hosted on **Vercel**.
- **Backend (`backend/`):** Python 3.11, FastAPI, Pydantic v2, `httpx`, `uvicorn`, `pytest`. Hosted on **Render** (free tier, 512 MB RAM).
- **Offline ML (`ml/`):** Pandas, NumPy, Scikit-learn, LightGBM, Joblib (`< 2 MB` serialized `.joblib` artefacts).
- **Database & Auth (`supabase/`):** Supabase PostgreSQL + Email/Password Auth + Row-Level Security (RLS).
- **Excluded:** Next.js, Node.js second backend, microservices, PyTorch/DL, LLMs, Redis, Kafka, Celery, MLflow, or C++ Google OR-Tools wheels.

---

## 2. High-Level System Architecture

```mermaid
flowchart LR
    USER["Vending Owner<br/>(Phone / Desktop)"] --> WEB["Vercel: React 19 + TS + Tailwind v4<br/>(Simple Mode + Fleet Mode, EN/BM)"]
    WEB -->|"Supabase Auth + RLS CRUD<br/>(machines, slots, sales, health)"| SB["Supabase PostgreSQL + Auth + RLS<br/>(15 tables, auth.uid() = owner_id)"]
    WEB -->|"REST /api/v1/decision/*<br/>& /api/v1/ops/*"| API["Render: Unified FastAPI Backend<br/>(Python 3.11 + Pydantic v2)"]
    API --> DEC["Decision Engine<br/>(LightGBM Quantile + Cold-Start + Newsvendor)"]
    API --> OPS["Operations Engine<br/>(.DEX Parser, Health Rules, Route/Scarcity Solver, Approvals)"]
    DEC -->|"BackgroundTasks UUID log"| SB
    OPS -->|"Authenticated writes (auth.py)"| SB
    ML["Offline ML Pipeline (ml/)<br/>Kaggle Central NJ CSV -> train.py"] -.->|"Compact .joblib + manifest + evaluation_report.json"| DEC
```

---

## 3. Monorepo Layout & Team File Ownership

| Member | Branch | Exclusive Files / Folders Owned | PR Reviewer |
| :--- | :--- | :--- | :--- |
| **Nurin** *(Team Lead — AI/ML & Decision Systems)* | `feat/decision-ml` | `ml/*`, `backend/app/decision_engine/*`, `backend/app/api/routes/decision.py`, `backend/app/db/client.py`, `backend/app/db/prediction_logger.py`, `backend/tests/test_decision_engine.py`, `backend/tests/test_ml_pipeline.py`, `render.yaml` | Nurisha |
| **Nurisha** *(Backend Systems & Operations)* | `feat/ops-backend` | `supabase/migrations/*`, `supabase/seed/*`, `backend/app/core/auth.py`, `backend/app/db/ops_repo.py`, `backend/app/ops/*`, `backend/app/api/routes/ops.py`, `backend/tests/test_ops.py` | Nurin |
| **Syafiqah** *(Core Mobile Frontend & Auth)* | `feat/ui-core` | `apps/web/src/features/auth/*`, `features/machines/*`, `features/shopping/*`, `lib/supabase.ts`, `lib/shopping.ts`, `pages/HomePage.tsx`, `MachinesPage.tsx`, `ShoppingPage.tsx`, `SettingsPage.tsx`, `i18n/en.ts`, `ms.ts`, `test/coreFlows.test.tsx`, `vercel.json` | Siti Nasyitah |
| **Siti Nasyitah** *(Fleet Map, Analytics, QA & Video)* | `feat/ui-fleet` | `apps/web/src/features/fleet/*`, `features/dex/*`, `features/approvals/*`, `features/insights/*`, `pages/FleetPage.tsx`, `InsightsPage.tsx`, `test/fleetFlows.test.tsx`, `README.md`, `docs/DEMO_PROOF.md` | Syafiqah |

---

## 4. UI & Brand Design System

- **Brand Tokens (`apps/web/src/index.css`, "Night Aurora"):** Primary Berry Plum `#8E2A6B`, Success Green `#15803D`, Accent Warm Amber `#B45309`, Aluminium cabinet `#E9EBF3`, keypad display Blush `#FBF0F7` / ink `#4A1538`, Page `#F7F7FB`, Card `#FFFFFF`, Border `#E3E3EE`, Ink `#14142E`, Muted `#4F4F6C`. The aurora glow (`--aurora-*`) is decoration only.
- **Typography:** `Plus Jakarta Sans` (`400/500/600/700/800`) for headings and body. Frosted `.glass` on the header, side rail and phone tab bar only.
- **Hard Gates:** Zero purple/indigo/violet as UI accents (allowed only inside the decorative `.aurora` glow; the Berry Plum brand colour is a magenta, not a purple), zero gradients outside `.aurora`, zero glassmorphism outside the `.glass` header, side rail and phone tab bar, zero gradient text, zero `hover:scale-*`, zero `transition-all`, monochrome Lucide icons only, real `<button>`/`<a>` (no `div onClick`), visible `<label>` and `focus-visible` states, colour never the only indicator, `prefers-reduced-motion` static fallback, zero hardcoded metrics, and `data-sample="true"` on all simulated demos/benchmarks.

---

## 5. Database Schema & Row-Level Security (`supabase/migrations/`)

All 15 tables live in `public` with `UUID` PKs, FK cascades, `CHECK` constraints, `TIMESTAMPTZ`, and strict `auth.uid() = owner_id` RLS (`202612010002_rls_policies.sql`):
`machines`, `slots` (`selection_code TEXT` supporting both `A1` and `101`), `sales_logs`, `restock_logs`, `health_issues`, `dispatch_plans`, `approvals`, `audit_logs` (append-only), `dex_uploads`, `prediction_logs` (`machine_id UUID REFERENCES machines(id)`), and `owner_settings` (one row per owner: Restock budget in RM and repair person contact; `202612050001_owner_settings.sql`, `202612050002_owner_repair_contact.sql`). `machines.stock_checked_at` (`202612050003_machine_stock_checked_at.sql`) records when the stock was last checked, so the app can warn when the numbers are 3 or more days old.

**Customer reports from the QR sticker (`202612050005_customer_reports.sql`):** each machine has a random `report_token` (32 hex characters, owner-only under RLS) printed as a QR code that opens the public page `/report/<token>`, which never shows the machine id. Customers are not signed in and never touch the tables: they can only call two `SECURITY DEFINER` functions, `get_report_machine` (machine name and place for the form) and `submit_customer_report` (checks the token, category, note length, phone format and consent, and allows at most 10 reports per machine per hour, then inserts one row). `customer_reports` (12th table) is owner-read-only except `status` (`pending` / `seen` / `resolved`) and `health_issue_id`; marking a report `resolved` wipes the optional customer phone number. Owners call `renew_report_token` ("Make a new QR", the old sticker stops working) and `turn_customer_report_into_issue` (one step: creates an open `health_issues` row, links it and marks the report seen). Customer reports stay separate from `health_issues` because they are unconfirmed until the owner checks the machine.

**Notifications (`202612050006_notifications.sql`, tables 13 to 15):** one engine for every owner alert. Database triggers create a `notifications` row in the same transaction as the event: a slot going Healthy to Low (same 30% rule as the app) or reaching 0, a customer QR report, a repair problem found by the backend (not one the owner typed in), and an approval waiting with status `pending`. An open row per `dedup_key` blocks duplicates, so repeated stock checks and retried saves add nothing; refilling, finishing a report or deciding an approval marks the row resolved (reading it never does). Owners can read, mark read and remove their own rows, never create them. `notification_preferences` holds phone alert settings (kinds, quiet hours in Malaysia time, language); `push_subscriptions` holds each browser, saved through `save_push_subscription`. Supabase Realtime streams the owner's own rows to the header bell. Phone alerts are queued in the same row (`push_status`) and sent by the backend (`POST /api/v1/notifications/push/dispatch`). Setup: [NOTIFICATIONS.md](NOTIFICATIONS.md).

**Terms of Use and Privacy Policy (`202612070001` to `202612070004`):** the private `legal` schema holds the active document versions (`legal.release`, now Terms 2.0 and Privacy 2.0), one acceptance record per owner and the optional training choice with its history. A trigger on `auth.users` rejects a new account unless it accepted the current versions, and saves the record in the same transaction. `public.has_current_legal_access()` is added to the owner policies, so an owner who has not accepted the current versions cannot read or change their data until they accept. The QR report page and the shared demo stay open. Details: [LEGAL_CONSENT.md](LEGAL_CONSENT.md).

---

## 6. AI/ML & Decision Engine Design (`ml/` + `backend/app/decision_engine/`)

- **3-Tier Data Provenance:** Tier 1 real Kaggle Central NJ sales transactions (sales only, no historical inventory); Tier 2 counterfactual inventory replay simulation; Tier 3 Malaysian cold-start pilot (`< 14` days history → per-slot Empirical-Bayes prior).
- **Shared 8-Feature Contract (`features.py`):** `["lag_1d", "lag_7d", "rolling_mean_7d", "rolling_std_7d", "day_of_week", "is_weekend", "dow_sin", "dow_cos"]` computed strictly with `shift(1)` for both `ml/train.py` and `predictor.py`.
- **Quantile Forecasting & Newsvendor Policy (`replenishment_policy.py`):**
  - LightGBM quantile models (`P50`, `P80`, `P90`) with post-hoc monotonicity (`0 <= p50 <= p80 <= p90`); cautious one-sided chronological conformal evaluation (default offsets to `0.0` if validation pinball loss degrades; never claim guaranteed finite-sample coverage on time series).
  - Critical fractile $\alpha^* = \text{clip}(c_u / (c_u + c_o),\; 0.50,\; 0.90)$ with explicit MYR underage/overage costs, $\sqrt{H}$ horizon spread scaling, capacity-bounded restock $0 \le Q^* \le C - S$, and piecewise-quantile RM shortage risk proxy.

---

## 7. Backend Operations & Locked REST API Surface (`/api/v1`)

| Method & Path | Owner | Purpose |
| :--- | :--- | :--- |
| `GET /api/v1/health` & `/ready` | Phase 1 Base | Liveness & honest dependency readiness (`database`, `decision_engine_artefacts`). |
| `POST /api/v1/decision/recommend` | Nurin | Uncertainty-aware slot forecast, Newsvendor `Q*`, RM risk, Next Visit, async `prediction_logs` write. |
| `GET /api/v1/decision/monitoring` | Nurin | Live inference count, mode split, avg latency, backfilled MAE/coverage. |
| `GET /api/v1/decision/evaluation` | Nurin | Serves verified `ml/artifacts/evaluation_report.json` with provenance tags. |
| `GET /api/v1/decision/forecast-series/{machine_id}/{sku_code}` | Nurin | Observed vs. Naive `MA-7` vs. VendraLoop `P50`/`P90` series for `InsightsPage`. |
| `POST /api/v1/ops/approvals/evaluate` | Phase 1 Base | Evaluates Tier-1 auto (`<= RM 350`) vs. Tier-2 owner approval with bilingual summaries. |
| `POST /api/v1/ops/approvals/decide` | Nurisha | Persists 1-click Approve/Reject decision to `approvals` + `audit_logs` (JWT-verified via `core/auth.py`). |
| `POST /api/v1/ops/ingest/dex` | Nurisha | Parses EVA-DTS `.DEX`/CSV (`<= 500 KB`), runs rule-based `health_rules.py`, optionally persists `dex_uploads`/faults. |
| `POST /api/v1/ops/routes/plan` | Nurisha | Pure-Python Haversine + Nearest-Neighbor + 2-Opt + Detour-Bundling + Scarcity allocation solver. |
| `GET /api/v1/ops/benchmark` | Nurisha | Simulated 4-way Shah Alam fleet benchmark (`provenance: simulated_shah_alam_benchmark`). |
| `POST /api/v1/notifications/push/dispatch` | Nurin | Sends due phone alerts (Web Push, VAPID) from the database queue; needs the `X-Dispatch-Secret` header; called every minute by a scheduler. |

---

## 8. Three Signature Shah Alam Demo Flows (Explicitly Labelled Simulated)

1. **Demo 1 — UiTM FSKM (`#04`, Empty-Slot Blind Spot):** `SKU-ICED-COFFEE` low stock + `empty_earlier_flag=true` → Decision Engine applies right-censoring recovery, outputs urgent Next Visit & WhatsApp cartons, and `InsightsPage` plots Naive `MA-7` vs. VendraLoop `P50`/`P90`.
2. **Demo 2 — Hospital Shah Alam (`#08`, Refill + Repair Merge):** `sample_machine_08_cooling_drift.dex` (`COMPRESSOR_TEMP_DRIFT`, `4.2°C → 7.4°C`) → `health_rules.py` assigns `1x RELAY-C12` (`RM 280` risk) → `route_optimizer.py` bundles ~2 km detour onto the nearby refill route on the Leaflet map.
3. **Demo 3 — Hicom-Glenmarie Depot (`.DEX` + Scarcity + 1-Click Approval):** Drag-and-drop `sample_machine_04_stockout.dex` updates map live; sliding Sparkling Water stock to 50% allocates bottles to highest-margin sites first and opens a Tier-2 approval card that persists to `approvals` + `audit_logs` on click.
