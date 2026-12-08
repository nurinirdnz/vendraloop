# VendraLoop — Agent Standing Instructions (`AGENTS.md`)

> **Mandatory standing rule for all coding agents:** Read and apply this file alongside [REQUIREMENTS.md](REQUIREMENTS.md), [SECURITY.md](SECURITY.md), and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before reading, planning, editing, or reviewing code in this repository. Never invent completed features, test results, real-world metrics, or fabricated pilot feedback. Respect team file ownership and Jira `VEN-XX` traceability.

---

## 1. Product Vision & Scope

**VendraLoop** is a hardware-free, mobile-first, bilingual (**English / Bahasa Melayu**) vending machine management and decision-support SaaS for Malaysian vending machine owners (Team `6bytestech`, UiTM — ILMUcode: Jom Bina Hackathon).

- **Simple Mode (1 Machine — Default):** 30-second phone Visual Slot Grid (`+ / -`, _"Ran empty earlier?"_ flag, 1-tap health issue report), clear Home **Next Visit** card, Auto Shopping & Car-Boot Packing List with **1-Tap Share to WhatsApp** and slow-mover swap tips.
- **Fleet Mode (2–20+ Machines — Reusable Scale):** Multi-owner Supabase Auth + RLS, real EVA-DTS `.DEX`/CSV audit file upload, Shah Alam interactive Leaflet route map combining refills + early preventive repairs, warehouse scarcity allocation, Tier-1 (`<= RM 350` auto) vs. Tier-2 (1-click owner approval) workflow with immutable audit logs, and live Model Transparency & Insights dashboard.

### Product outcome

VendraLoop should help an owner answer three practical questions:

1. **When should I visit?**
2. **What should I buy or restock?**
3. **Which machine needs attention or fixing?**

The product should reduce guesswork, unnecessary trips, stockouts, and avoidable repair disruption without requiring owners to buy extra hardware. Treat VendraLoop as an **intelligent business assistant and decision-support system**, not merely a collection of forms, charts, or raw analytics.

### Locked tech stack & strict exclusions

- **Frontend (`apps/web/`):** React 19, TypeScript, Vite, Tailwind CSS v4 (`@theme`), React Router v7, `@supabase/supabase-js`, Lucide icons, Leaflet, Recharts. Hosted on **Vercel**.
- **Backend (`backend/`):** Python 3.11, FastAPI, Pydantic v2, `httpx`, `uvicorn`, `pytest`. Hosted on **Render** (free tier, 512 MB RAM).
- **Offline ML (`ml/`):** Pandas, NumPy, Scikit-learn, LightGBM, Joblib (`< 2 MB` serialized `.joblib` artefacts).
- **Database & Auth (`supabase/`):** Supabase PostgreSQL + Email/Password Auth + Row-Level Security (RLS).
- **STRICTLY EXCLUDED (do not introduce):** Next.js, a second Node.js backend, microservices, PyTorch/deep learning, LLMs, Redis, Kafka, Celery, MLflow, or heavy C++ Google OR-Tools wheels.

---

## 2. Monorepo Layout & Team File Ownership (Zero Clashes)

| Member                                                 | Branch             | Exclusive files / folders owned                                                                                                                                                                                                                                       | PR reviewer   |
| :----------------------------------------------------- | :----------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------ |
| **Nurin** _(Team Lead — AI/ML & Decision Systems)_     | `feat/decision-ml` | `ml/*`, `backend/app/decision_engine/*`, `backend/app/api/routes/decision.py`, `backend/app/db/client.py`, `backend/app/db/prediction_logger.py`, `backend/tests/test_decision_engine.py`, `backend/tests/test_ml_pipeline.py`, `render.yaml`                         | Nurisha       |
| **Nurisha** _(Backend Systems & Operations)_           | `feat/ops-backend` | `supabase/migrations/*`, `supabase/seed/*`, `backend/app/core/auth.py`, `backend/app/db/ops_repo.py`, `backend/app/ops/*`, `backend/app/api/routes/ops.py`, `backend/tests/test_ops.py`                                                                               | Nurin         |
| **Syafiqah** _(Core Mobile Frontend & Auth)_           | `feat/ui-core`     | `apps/web/src/features/auth/*`, `features/machines/*`, `features/shopping/*`, `lib/supabase.ts`, `lib/shopping.ts`, `pages/HomePage.tsx`, `MachinesPage.tsx`, `ShoppingPage.tsx`, `SettingsPage.tsx`, `i18n/en.ts`, `ms.ts`, `test/coreFlows.test.tsx`, `vercel.json` | Siti Nasyitah |
| **Siti Nasyitah** _(Fleet Map, Analytics, QA & Video)_ | `feat/ui-fleet`    | `apps/web/src/features/fleet/*`, `features/dex/*`, `features/approvals/*`, `features/insights/*`, `pages/FleetPage.tsx`, `InsightsPage.tsx`, `test/fleetFlows.test.tsx`, `README.md`, `docs/DEMO_PROOF.md`                                                            | Syafiqah      |

- **Shared files requiring quick coordination:** `backend/app/schemas/decision.py`, `backend/app/schemas/ops.py`, `backend/app/main.py`, `apps/web/src/types/api.ts`, `apps/web/src/lib/api.ts`, `apps/web/package.json`, `apps/web/src/routes/AppRoutes.tsx`.
- **Jira & Git traceability:** Branches use `<type>/VEN-XX-short-name`; commits start with `VEN-XX: ...`; PR bodies include `Jira: VEN-XX`. Follow the active sprint's date and naming conventions where applicable; do not hardcode an expired date window into permanent instructions.
- **Ownership rule:** Do not edit another member's exclusive files without explicit coordination or approval. When a requested change crosses ownership boundaries, identify the files involved and coordinate before changing them. Shared-file changes also require coordination.

---

## 3. UI & Brand Design System (Mandatory Anti-Slop & UX Rules)

### Brand tokens (`apps/web/src/index.css` — Tailwind v4 `@theme`)

- **Palette name:** "Night Aurora", taken from the team's gradient reference (night navy, blue, white, lime, pink-magenta).
- **Primary brand hue:** Berry Plum `#8E2A6B` (`--color-primary`, white text contrast `7.8:1`), taken from the gradient's magenta. Use it for buttons, links, active tabs and the logo.
- **Status colours (always with an icon and a word):** Healthy / saved / done is Green `#15803D` (`--color-success`, `5.0:1`); Low / warning is Amber (below); Empty / error is Red (`red-700`). Never use the brand plum to mean "healthy".
- **Urgency / logistics accent:** Warm Amber `#B45309` (`--color-accent`, white text contrast `5.0:1`), for low stock, urgency and warnings.
- **Overall feel:** light, soft and Apple-like. Avoid large black areas next to the light page (team feedback: too harsh).
- **Machine surfaces:** Aluminium `#E9EBF3` (`--color-cabinet`, the light vending cabinet), and the keypad display, Blush `#FBF0F7` with plum ink `#4A1538` (`--color-lcd-screen` / `--color-lcd-ink`, 13:1). Night `#0B0B1F` (`--color-night`) is the aurora's darkest tone only, not a surface colour.
- **Aurora glow:** `--aurora-*` tokens in `index.css` (blue, white, lime, pink, magenta). Used only for the pastel `.aurora` glass (dark text on a soft white wash) and the light galaxy page background.
- **Surfaces & ink:** Page `#F7F7FB`, Card `#FFFFFF`, Border `#E3E3EE`, Primary Ink `#14142E` (`17.9:1`), Muted Ink `#4F4F6C` (`7.9:1`). Tailwind's `slate-*` scale is retuned in `@theme` to a navy-tinted grey, so use `slate-*` for neutrals rather than other grey scales.
- **Typography:** One family, `Plus Jakarta Sans` (`400/500/600/700/800`), for headings and body. Headings use tight tracking (`-0.02em`); hero titles use `800`. Headings `leading-tight tracking-tight`; body `leading-relaxed max-w-prose text-left`.
- **Radius scale:** Inputs and buttons `rounded-md` (hero calls to action may use `rounded-full`); cards and tables `rounded-2xl`; the machine cabinet `1.5rem`; badges `rounded-full` / `rounded-sm`.
- **Glass:** Frosted glass (`.glass` in `index.css`) is allowed only on the header, the desktop side rail and the phone tab bar. It has a near-solid fallback when blur is missing and a solid fallback under `prefers-reduced-transparency`. Cards stay solid white.

### Hard gates (Zero Tolerance)

- **NEVER use:** Purple/indigo/violet as UI accents (buttons, links, text, badges; these hues are allowed only inside the decorative `.aurora` glow, by team decision), other gradients outside `.aurora`, gradient headline text (`bg-clip-text`), `hover:scale-*`, `transition-all`, spinning loader icons (`animate-spin` / `Loader2`), glassmorphism outside the `.glass` bars (header, side rail, phone tab bar), emoji as UI icons (use monochrome **Lucide** icons only), `<div onClick>`, `any` types, `console.log`, `dangerouslySetInnerHTML`, or client-side secrets.
- **ALWAYS enforce:** `<html lang>` synced to active language (`en`/`ms`), landmarks (`header`, `nav`, `main`, `footer`), real `<button>` and `<a>` controls, visible `<label>` on every input, visible `focus-visible` outlines, colour paired with text/icon (never colour alone), skeleton loading placeholders via `LoadingState` (`motion-safe:animate-pulse` with static `prefers-reduced-motion` fallback), smooth mobile touch (`touch-action: manipulation`, no default tap flash), `prefers-reduced-motion` static fallback, and `375 / 768 / 1024 / 1440 px` zero horizontal scroll.
- **Copy & honesty (simple everyday words only):** Every label, heading, chart key, button, card, and message in the UI (`en.ts`, `ms.ts`, and components) MUST use simple, easy-to-understand everyday words in Malaysian English and polite Bahasa Melayu (_Stock, Restock, Next visit, Needs attention, Sold out early, RM 25_; use polite BM _ini / itu / sahaja_, avoid slang _ni / tu / je_). NEVER show hard, heavy, or technical/ML/dev jargon or raw code names in the UI (no _P50/P90, Newsvendor, conformal, pinball, counterfactual, censoring, RLS, JWT, `vendraloop_quantile_lgbm`, `seasonal_naive_7d`_), and avoid hype words such as _Supercharge, Seamless,_ or _Cutting-edge_. Never fabricate metrics or testimonials; label all sample/simulated data with `data-sample="true"` and visible disclaimers.

### 3.1 Product UX Principles (Mandatory)

These principles apply to every owner-facing workflow, including Home, Machines, Restock, Fleet, Insights, Approvals, and Settings.

#### A. Design for the owner's task

- Design for Malaysian vending operators, not developers, data scientists, or enterprise analysts.
- Prioritise the real tasks owners need to complete: check stock, decide when to visit, prepare what to buy, identify machine problems, review a plan, and approve or reject actions.
- Make the next useful action clear without making users interpret technical system details.
- Keep common tasks fast and straightforward, especially on mobile and for owners managing only one to three machines.
- Support larger operators with access to fleet-level detail without forcing small operators to see unnecessary complexity.

#### B. Decision-oriented information

- Present information to help owners make a decision, not simply to display everything the system can calculate.
- For each major insight or recommendation, explain where applicable:
  1. **What happened or may happen?**
  2. **Why does it matter to the business?**
  3. **What action can the owner take next?**
- Prioritise exceptions and useful actions over decorative charts, generic scores, or long lists of metrics.
- Link recommendations to the relevant existing workflow only when that destination and action actually exist.
- Do not create fake alerts, recommendations, urgency, or actions to fill empty space.

#### C. Progressive disclosure

- Show the most important information first and supporting detail only when it is useful.
- Keep advanced explanations, detailed comparisons, and technical monitoring available without making them dominate the default owner experience.
- Use expandable details, contextual help, or secondary views when they genuinely reduce clutter.
- Do not hide information needed to understand a recommendation, cost, warning, or approval decision.
- Avoid excessive cards, repeated metrics, dense tables, and unnecessary charts.

#### D. Metric and chart clarity

- Every owner-facing metric must have a clear label, unit, and enough context to understand what it measures.
- Explain unfamiliar terms in everyday language through concise descriptions or contextual tooltips.
- Distinguish actual results, historical averages, estimates, forecasts, upper-demand estimates, and simulated comparisons.
- Use units consistently where applicable: `RM`, `items/day`, `items`, `visits`, `km`, and `days`.
- Do not label item counts as revenue, lost sales, or monetary loss unless the required price and calculation data support that interpretation.
- Do not present a model estimate as a confirmed outcome or imply a level of precision the data does not support.
- Charts must have understandable titles, axes, legends, date context, units, and useful tooltips. Remove chart elements that do not help a user understand performance or take action.

#### E. Recommendations and trade-offs

- Explain why a strategy or recommendation is preferred using the actual comparison criteria and available data.
- Do not automatically recommend the cheapest option if it creates materially higher stockout risk, missed demand, extra visits, or machine reliability problems.
- Where relevant, make trade-offs between operating cost, stock availability, missed demand, travel distance, visit count, and machine health understandable.
- Only claim that a strategy is _best_, _cheapest_, _safer_, or _saves money_ when the underlying data and comparison method support that claim.
- State the comparison period, assumptions, and whether results are simulated when those details affect interpretation.
- Preserve owner control over operational decisions and financial commitments. Never imply that VendraLoop has performed an action until it has actually been confirmed.

#### F. Insights page information hierarchy

When designing or changing Insights, use this as the default information hierarchy, adapting it to the actual available data and product requirements:

1. **Business overview:** A quick view of the most useful available business measures.
2. **Needs attention:** Machines, products, or operational issues that may need action.
3. **Sales performance:** Actual sales compared with suitable historical or forecast context.
4. **Restocking performance:** Stockout patterns, restocking needs, and strategy comparisons.
5. **Fleet operations:** Visits, routes, repairs, distance, and operational cost comparisons.
6. **Advanced system details:** Forecast model and technical monitoring information for users who need it.

- Do not display a metric simply because it exists in an API response. Include it when it helps the intended user understand performance or make a decision.
- Keep technical model monitoring secondary to business outcomes. Model version, response time, estimate counts, and model diagnostics generally belong in an advanced section rather than the primary business overview.
- Do not force empty or unavailable sections into the page. Handle unavailable data honestly and explain what is missing when useful.

#### G. Real, simulated, and missing data

- Clearly distinguish real owner data, simulated demonstrations, historical benchmarks, and offline model evaluation.
- Never combine separate data sources unless the calculation is valid, documented, and clearly labelled.
- Never present simulated results as actual owner performance or real pilot outcomes.
- Missing data must not be displayed as zero. Use a clear unavailable state such as _Not available_ when appropriate.
- Do not invent savings, trends, percentages, forecasts, performance improvements, or user feedback.
- Keep demo labels and disclaimers visible enough to prevent misunderstanding without overwhelming the interface.
- Preserve the existing source and meaning of each metric. If the meaning of a metric is unclear, inspect its calculation and data contract before renaming or reinterpreting it.

#### H. Bilingual experience

- All new owner-facing labels, explanations, chart tooltips, empty states, warnings, and recommendations must work in both English and Bahasa Melayu.
- Use the existing internationalisation implementation and translation dictionaries. Do not hardcode interface copy into components when the project already provides translations.
- Use natural Malaysian English and polite, understandable Bahasa Melayu. Preserve the meaning of technical or financial information during translation; do not translate word-for-word if that makes the message confusing.
- Verify that language switching updates the complete affected view, including chart labels and dynamically generated messages.

### Motion & Animation Guidelines (Calm, Apple-Style Feel)

- **Principles:** Use little motion (only hero content, section headers, cards, and interactive states — never animate body paragraphs one by one). Keep travel small (`8–30px` max via `--rise: 20px`); never bounce, spin, overshoot, rotate, skew, or scale from `0`. Fade slower than movement (`--fade-dur: 0.9s` vs `--move-dur: 0.7s`) so elements settle softly. Play scroll reveals **once** via `IntersectionObserver` (`rootMargin: '0px 0px -15% 0px'`, unobserve after trigger — never `scroll` listeners or replay).
- **Locked `:root` tokens (`apps/web/src/index.css`):** `--ease-standard: cubic-bezier(0.4,0,0.6,1)`, `--ease-out: cubic-bezier(0,0,0.2,1)`, `--ease-build: cubic-bezier(0.45,0,0.55,1)`, `--rise: 20px`, `--fade-dur: 0.9s`, `--move-dur: 0.7s`, `--stagger: 0.15s`, `--ui-fast: 0.24s`, `--ui-med: 0.5s`.
- **Patterns & constraints:**
  - **Vending theme (approved ambient motion):** the faint snack-pattern page backdrop (`body::before`, 140s per loop) and the `.aurora` glow (26s) are the only always-moving layers. Both use transform only, stay behind solid cards, and stand still under `prefers-reduced-motion`. Small one-shot moments are fine where they explain an action (for example, a snack dropping into the pick-up tray when a keypad key is pressed). Do not add more looping motion.
  - Use `data-reveal="load"` for above-the-fold hero/headers (~120ms delay, finishes `< 1.2s`), `data-reveal` for scroll-revealed cards/sections, and `data-reveal-group` on parents to stagger up to 6 siblings (`useRevealOnRoute` in `apps/web/src/lib/useReveal.ts`).
  - Animate only `opacity` and `transform` (never `width`, `height`, `top`, `left`, or `margin`). Keep VendraLoop Hard Gates intact: **no `hover:scale-*`**, **no `transition-all`**, **blur only through the shared `.glass` class** on the header, side rail and phone tab bar.
  - Always scope hidden start states to `.js [data-reveal]` (with `no-js` → `js` swap in `index.html`) and enforce `@media (prefers-reduced-motion: reduce)` instant static fallback.

---

## 4. Database, AI/ML & Backend Rules

- **Database (`supabase/migrations/`):** 15 app tables in `public` (`machines`, `slots`, `sales_logs`, `restock_logs`, `health_issues`, `dispatch_plans`, `approvals`, `audit_logs`, `dex_uploads`, `prediction_logs`, `owner_settings`, `customer_reports`, `notifications`, `notification_preferences`, `push_subscriptions`), plus the private `legal` and `demo_readonly` schemas, with strict `auth.uid() = owner_id` RLS (`audit_logs` append-only; `slots.selection_code` is `TEXT` supporting both `A1` and `101`; `prediction_logs.machine_id` requires valid `machines.id` UUID).
- **AI/ML honesty (`ml/` + `backend/app/decision_engine/`):**
  - Strictly separate Tier 1 (real Kaggle Central NJ transactions — sales only, no historical inventory), Tier 2 (counterfactual simulation replay), and Tier 3 (Malaysian cold-start pilot).
  - Share the exact same 8 leak-free temporal features (`lag_1d`, `lag_7d`, `rolling_mean_7d`, `rolling_std_7d`, `day_of_week`, `is_weekend`, `dow_sin`, `dow_cos`) between `ml/train.py` and `predictor.py` (`features.py`).
  - LightGBM Quantile (`P50`/`P80`/`P90`) with monotonic ordering, critical fractile `alpha*` clamped to `[0.50, 0.90]`, independent-day `sqrt(H)` horizon spread scaling, piecewise-quantile RM shortage risk proxy, capacity bounds `0 <= Q* <= capacity - stock`, and per-slot cold-start fallback. Never claim guaranteed finite-sample conformal coverage on time series.
- **Backend operations (`backend/app/ops/` + `core/auth.py`):**
  - Verify Supabase JWT (`core/auth.py`) on server-side write endpoints.
  - Keep `health_rules.py` explicitly rule-based (never mislabelled as ML): `COMPRESSOR_TEMP_DRIFT` / `4.2°C → 7.4°C` → `1x RELAY-C12` (`RM 280` risk).
  - Pure-Python Haversine + Nearest-Neighbor + 2-Opt + Detour-Bundling + Scarcity solver (`route_optimizer.py`).
  - Tier 1 auto (`<= RM 350`) vs. Tier 2 owner approval (`approval_policy.py` + `ops_repo.py`).

---

## 5. Software Engineering Standards (Mandatory Across All Code)

**Primary rule:** Make the smallest clear, correct, and maintainable change that fully satisfies the requirement.

- **Core principles:**
  - **KISS:** Prefer simple, readable control flow over clever tricks or unnecessary layers.
  - **YAGNI:** Build confirmed requirements only—no speculative frameworks or extra infrastructure.
  - **DRY:** Reuse genuinely shared logic; avoid premature abstractions that hurt readability.
  - **SOLID & separation of concerns:** Keep API routing thin; separate business rules, DB persistence, offline ML training, live inference, and UI presentation.
- **Inspect before changing:** Never assume how code works from filenames. Read target files, callers, schemas, and tests first; never rewrite working code just for style or edit another teammate's owned files uncoordinated.
- **Clean code & documentation:**
  - Use explicit types/return types (no `any` or `Any`), named constants instead of magic numbers (document units: `units/day`, `days`, `RM`), early returns, and zero dead code or `console.log`.
  - Add a short, useful docstring or JSDoc comment on every public/exported function, class, React component, API endpoint, and non-trivial helper (covering purpose, non-obvious inputs/units, output, side effects, and assumptions).
- **Security & error handling:**
  - Validate all external input at system boundaries (Pydantic on server, validation on client); enforce auth & Supabase RLS on server/DB, never only in the UI.
  - Return friendly bilingual user-safe error envelopes—never expose stack traces, secrets, file paths, or tokens in responses or logs.
- **Plain-language owner copy (EN & BM — zero jargon):**
  - Write every UI string for a busy, non-technical Malaysian vending owner so anyone can understand it in 5 seconds (_Stock, Restock, Next visit, Needs attention, Saved, RM 25_). Never use hard or heavy words, academic/ML jargon, or raw snake_case code names in any screen, chart, table, or error banner; use clear action buttons (_Save changes_, _Approve order_, _Share to WhatsApp_).
  - Handle all 4 UI states honestly (`loading`, `empty`, `error`, `success`); never claim an action succeeded until confirmed.
- **Testing & verification workflow (`Inspect → Plan → Implement → Verify → Report`):**
  - Add/update tests for normal, boundary, and invalid cases (`pytest -v` for backend; `npm run typecheck`, `lint`, `test`, `build` for frontend).
  - Never weaken/delete tests to make them pass, and never claim a check passed unless actually executed.
  - **Explain every change in the final report:** Briefly state _what_ changed in each file, _why_ this approach was chosen, how data flows end-to-end, and at least one key edge case handled so the developer fully understands the diff.

For full diagrams, API contracts, and the 3 Shah Alam demo flows, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
