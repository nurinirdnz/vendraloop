# VendraLoop — Agent Standing Instructions (`AGENTS.md`)

> **Mandatory Standing Rule for All Coding Agents:** Read and apply this file alongside [REQUIREMENTS.md](REQUIREMENTS.md), [SECURITY.md](SECURITY.md), and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before reading, planning, editing, or reviewing any code in this repository. Never invent completed features, test results, real-world metrics, or fabricated pilot feedback. Respect team file ownership and Jira `VEN-XX` traceability.

---

## 1. Product Vision & Scope

**VendraLoop** is a hardware-free, mobile-first, bilingual (**English / Bahasa Melayu**) vending machine management and decision-support SaaS for Malaysian vending machine owners (Team `6bytestech`, UiTM — ILMUcode: Jom Bina Hackathon).

- **Simple Mode (1 Machine — Default):** 30-second phone Visual Slot Grid (`+ / -`, *"Ran empty earlier?"* flag, 1-tap health issue report), clear Home **Next Visit** card, Auto Shopping & Car-Boot Packing List with **1-Tap Share to WhatsApp** and slow-mover swap tips.
- **Fleet Mode (2–20+ Machines — Reusable Scale):** Multi-owner Supabase Auth + RLS, real EVA-DTS `.DEX`/CSV audit file upload, Shah Alam interactive Leaflet route map combining refills + early preventive repairs, warehouse scarcity allocation, Tier-1 (`<= RM 350` auto) vs. Tier-2 (1-click owner approval) workflow with immutable audit logs, and live Model Transparency & Insights dashboard.

### Locked Tech Stack & Strict Exclusions
- **Frontend (`apps/web/`):** React 19, TypeScript, Vite, Tailwind CSS v4 (`@theme`), React Router v7, `@supabase/supabase-js`, Lucide icons, Leaflet, Recharts. Hosted on **Vercel**.
- **Backend (`backend/`):** Python 3.11, FastAPI, Pydantic v2, `httpx`, `uvicorn`, `pytest`. Hosted on **Render** (free tier, 512 MB RAM).
- **Offline ML (`ml/`):** Pandas, NumPy, Scikit-learn, LightGBM, Joblib (`< 2 MB` serialized `.joblib` artefacts).
- **Database & Auth (`supabase/`):** Supabase PostgreSQL + Email/Password Auth + Row-Level Security (RLS).
- **STRICTLY EXCLUDED (Do NOT introduce):** Next.js, a second Node.js backend, microservices, PyTorch/deep learning, LLMs, Redis, Kafka, Celery, MLflow, or heavy C++ Google OR-Tools wheels.

---

## 2. Monorepo Layout & Team File Ownership (Zero Clashes)

| Member | Branch | Exclusive Files / Folders Owned | PR Reviewer |
| :--- | :--- | :--- | :--- |
| **Nurin** *(Team Lead — AI/ML & Decision Systems)* | `feat/decision-ml` | `ml/*`, `backend/app/decision_engine/*`, `backend/app/api/routes/decision.py`, `backend/app/db/client.py`, `backend/app/db/prediction_logger.py`, `backend/tests/test_decision_engine.py`, `backend/tests/test_ml_pipeline.py`, `render.yaml` | Nurisha |
| **Nurisha** *(Backend Systems & Operations)* | `feat/ops-backend` | `supabase/migrations/*`, `supabase/seed/*`, `backend/app/core/auth.py`, `backend/app/db/ops_repo.py`, `backend/app/ops/*`, `backend/app/api/routes/ops.py`, `backend/tests/test_ops.py` | Nurin |
| **Syafiqah** *(Core Mobile Frontend & Auth)* | `feat/ui-core` | `apps/web/src/features/auth/*`, `features/machines/*`, `features/shopping/*`, `lib/supabase.ts`, `lib/shopping.ts`, `pages/HomePage.tsx`, `MachinesPage.tsx`, `ShoppingPage.tsx`, `SettingsPage.tsx`, `i18n/en.ts`, `ms.ts`, `test/coreFlows.test.tsx`, `vercel.json` | Siti Nasyitah |
| **Siti Nasyitah** *(Fleet Map, Analytics, QA & Video)* | `feat/ui-fleet` | `apps/web/src/features/fleet/*`, `features/dex/*`, `features/approvals/*`, `features/insights/*`, `pages/FleetPage.tsx`, `InsightsPage.tsx`, `test/fleetFlows.test.tsx`, `README.md`, `docs/DEMO_PROOF.md` | Syafiqah |

- **Shared files requiring quick coordination:** `backend/app/schemas/decision.py`, `backend/app/schemas/ops.py`, `backend/app/main.py`, `apps/web/src/types/api.ts`, `apps/web/src/lib/api.ts`, `apps/web/package.json`, `apps/web/src/routes/AppRoutes.tsx`.
- **Jira & Git traceability:** Branches `<type>/VEN-XX-short-name`; commits start with `VEN-XX: ...` (dated **1–7 Dec 2026**); PR body includes `Jira: VEN-XX`.

---

## 3. UI & Brand Design System (Mandatory Anti-Slop & UX Rules)

### Brand Tokens (`apps/web/src/index.css` — Tailwind v4 `@theme`)
- **Primary Brand Hue:** Deep Teal `#0F766E` (`--color-primary`, white text contrast `5.5:1`)
- **Urgency / Logistics Accent:** Warm Clay `#B45309` (`--color-accent`, white text contrast `5.0:1`)
- **Surfaces & Ink:** Page `#F8FAFC`, Card `#FFFFFF`, Border `#E2E8F0`, Primary Ink `#0F172A` (`17.1:1`), Muted Ink `#475569` (`7.2:1`).
- **Typography:** Display `Bricolage Grotesque` (`500/700`), Body `Inter` (`400/500/700`). Headings `leading-tight tracking-tight`; body `leading-relaxed max-w-prose text-left`.
- **Radius Scale:** Inputs/buttons `rounded-md`; cards/tables `rounded-lg`; modals/drawers `rounded-xl`; badges `rounded-full` / `rounded-sm`.

### Hard Gates (Zero Tolerance)
- **NEVER use:** Purple/indigo/violet accents, gradient headline text (`bg-clip-text`), `hover:scale-*`, `transition-all`, spinning loader icons (`animate-spin` / `Loader2`), glassmorphic navbars, emoji as UI icons (use monochrome **Lucide** icons only), `<div onClick>`, `any` types, `console.log`, `dangerouslySetInnerHTML`, or client-side secrets.
- **ALWAYS enforce:** `<html lang>` synced to active language (`en`/`ms`), landmarks (`header`, `nav`, `main`, `footer`), real `<button>` and `<a>` controls, visible `<label>` on every input, visible `focus-visible` outlines, colour paired with text/icon (never colour alone), skeleton loading placeholders via `LoadingState` (`motion-safe:animate-pulse` with static `prefers-reduced-motion` fallback), smooth mobile touch (`touch-action: manipulation`, no default tap flash), `prefers-reduced-motion` static fallback, and `375 / 768 / 1024 / 1440 px` zero horizontal scroll.
- **Copy & Honesty (Simple Everyday Words Only):** Every label, heading, chart key, button, card, and message in the UI (`en.ts`, `ms.ts`, and components) MUST use **simple, very easy-to-understand everyday words** in Malaysian English and polite Bahasa Melayu (*Stock, Restock, Next visit, Needs attention, Sold out early, RM 25*; use polite BM *ini / itu / sahaja*, avoid slang *ni / tu / je*). **NEVER show hard, heavy, or technical/ML/dev jargon or raw code names in the UI** (no *P50/P90, Newsvendor, conformal, pinball, counterfactual, censoring, RLS, JWT, `vendraloop_quantile_lgbm`, `seasonal_naive_7d`*, and zero hype words like *Supercharge / Seamless / Cutting-edge*). **Never fabricate metrics or testimonials;** label all sample/simulated data with `data-sample="true"` and visible disclaimers.

### Motion & Animation Guidelines (Calm, Apple-Style Feel)
- **Principles:** Use little motion (only hero content, section headers, cards, and interactive states — never animate body paragraphs one by one). Keep travel small (`8–30px` max via `--rise: 20px`); never bounce, spin, overshoot, rotate, skew, or scale from `0`. Fade slower than movement (`--fade-dur: 0.9s` vs `--move-dur: 0.7s`) so elements settle softly. Play scroll reveals **once** via `IntersectionObserver` (`rootMargin: '0px 0px -15% 0px'`, unobserve after trigger — never `scroll` listeners or replay).
- **Locked `:root` Tokens (`apps/web/src/index.css`):** `--ease-standard: cubic-bezier(0.4,0,0.6,1)`, `--ease-out: cubic-bezier(0,0,0.2,1)`, `--ease-build: cubic-bezier(0.45,0,0.55,1)`, `--rise: 20px`, `--fade-dur: 0.9s`, `--move-dur: 0.7s`, `--stagger: 0.15s`, `--ui-fast: 0.24s`, `--ui-med: 0.5s`.
- **Patterns & Constraints:**
  - Use `data-reveal="load"` for above-the-fold hero/headers (~120ms delay, finishes `< 1.2s`), `data-reveal` for scroll-revealed cards/sections, and `data-reveal-group` on parents to stagger up to 6 siblings (`useRevealOnRoute` in `apps/web/src/lib/useReveal.ts`).
  - Animate only `opacity` and `transform` (never `width`, `height`, `top`, `left`, or `margin`). Keep VendraLoop Hard Gates intact: **no `hover:scale-*`**, **no `transition-all`**, **no glassmorphic/blur navbars** (keep solid white sticky header).
  - Always scope hidden start states to `.js [data-reveal]` (with `no-js` → `js` swap in `index.html`) and enforce `@media (prefers-reduced-motion: reduce)` instant static fallback.

---

## 4. Database, AI/ML & Backend Rules

- **Database (`supabase/migrations/`):** 10 tables (`machines`, `slots`, `sales_logs`, `restock_logs`, `health_issues`, `dispatch_plans`, `approvals`, `audit_logs`, `dex_uploads`, `prediction_logs`) with strict `auth.uid() = owner_id` RLS (`audit_logs` append-only; `slots.selection_code` is `TEXT` supporting both `A1` and `101`; `prediction_logs.machine_id` requires valid `machines.id` UUID).
- **AI/ML Honesty (`ml/` + `backend/app/decision_engine/`):**
  - Strictly separate Tier 1 (real Kaggle Central NJ transactions — sales only, no historical inventory), Tier 2 (counterfactual simulation replay), and Tier 3 (Malaysian cold-start pilot).
  - Share the exact same 8 leak-free temporal features (`lag_1d`, `lag_7d`, `rolling_mean_7d`, `rolling_std_7d`, `day_of_week`, `is_weekend`, `dow_sin`, `dow_cos`) between `ml/train.py` and `predictor.py` (`features.py`).
  - LightGBM Quantile (`P50`/`P80`/`P90`) with monotonic ordering, critical fractile `alpha*` clamped to `[0.50, 0.90]`, independent-day $\sqrt{H}$ horizon spread scaling, piecewise-quantile RM shortage risk proxy, capacity bounds `0 <= Q* <= capacity - stock`, and per-slot cold-start fallback. Never claim guaranteed finite-sample conformal coverage on time series.
- **Backend Operations (`backend/app/ops/` + `core/auth.py`):**
  - Verify Supabase JWT (`core/auth.py`) on server-side write endpoints.
  - Keep `health_rules.py` explicitly rule-based (never mislabelled as ML): `COMPRESSOR_TEMP_DRIFT` / `4.2°C → 7.4°C` → `1x RELAY-C12` (`RM 280` risk).
  - Pure-Python Haversine + Nearest-Neighbor + 2-Opt + Detour-Bundling + Scarcity solver (`route_optimizer.py`).
  - Tier 1 auto (`<= RM 350`) vs. Tier 2 owner approval (`approval_policy.py` + `ops_repo.py`).

---

## 5. Software Engineering Standards (Mandatory Across All Code)

**Primary rule:** Make the smallest clear, correct, and maintainable change that fully satisfies the requirement.

- **Core Principles:**
  - **KISS:** Prefer simple, readable control flow over clever tricks or unnecessary layers.
  - **YAGNI:** Build confirmed requirements only—no speculative frameworks or extra infrastructure.
  - **DRY:** Reuse genuinely shared logic; avoid premature abstractions that hurt readability.
  - **SOLID & Separation of Concerns:** Keep API routing thin; separate business rules, DB persistence, offline ML training, live inference, and UI presentation.
- **Inspect Before Changing:** Never assume how code works from filenames. Read target files, callers, schemas, and tests first; never rewrite working code just for style or edit another teammate's owned files uncoordinated.
- **Clean Code & Documentation:**
  - Use explicit types/return types (no `any` or `Any`), named constants instead of magic numbers (document units: `units/day`, `days`, `RM`), early returns, and zero dead code or `console.log`.
  - Add a short, useful docstring or JSDoc comment on every public/exported function, class, React component, API endpoint, and non-trivial helper (covering purpose, non-obvious inputs/units, output, side effects, and assumptions).
- **Security & Error Handling:**
  - Validate all external input at system boundaries (Pydantic on server, validation on client); enforce auth & Supabase RLS on server/DB, never only in the UI.
  - Return friendly bilingual user-safe error envelopes—never expose stack traces, secrets, file paths, or tokens in responses or logs.
- **Plain-Language Owner Copy (EN & BM — Zero Jargon):**
  - Write every UI string for a busy, non-technical Malaysian vending owner so anyone can understand it in 5 seconds (*Stock, Restock, Next visit, Needs attention, Saved, RM 25*). Never use hard or heavy words, academic/ML jargon, or raw snake_case code names in any screen, chart, table, or error banner; use clear action buttons (*Save changes*, *Approve order*, *Share to WhatsApp*).
  - Handle all 4 UI states honestly (`loading`, `empty`, `error`, `success`); never claim an action succeeded until confirmed.
- **Testing & Verification Workflow (`Inspect → Plan → Implement → Verify → Report`):**
  - Add/update tests for normal, boundary, and invalid cases (`pytest -v` for backend; `npm run typecheck`, `lint`, `test`, `build` for frontend).
  - Never weaken/delete tests to make them pass, and never claim a check passed unless actually executed.
  - **Explain every change in the final report:** Briefly state *what* changed in each file, *why* this approach was chosen, how data flows end-to-end, and at least one key edge case handled so the developer fully understands the diff.

For full diagrams, API contracts, and the 3 Shah Alam demo flows, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
