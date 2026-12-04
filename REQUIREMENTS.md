# REQUIREMENTS.md — VendraLoop

Single source of truth for **what VendraLoop must do** for the **ILMUcode: Jom Bina Hackathon (YTL AI Labs)** — Team `6bytestech` (UiTM). AI assistants: check every feature against this file (and `AGENTS.md`, `SECURITY.md`, `docs/ARCHITECTURE.md`) before designing or writing code.

---

## 1. Product Goal & Target Users

**VendraLoop** is a hardware-free, mobile-first, bilingual (**English / Bahasa Melayu**) AI vending machine management and decision-support SaaS for Malaysian vending operators.

| Persona | Fleet Size | Core Pain Point | Mode Used |
| --- | --- | --- | --- |
| **Encik Amir** *(Solo Malaysian Owner)* | 1 machine | Guesses restock quantities in a notebook, runs out of top sellers (Milo/100Plus), forgets slow movers, no telemetry hardware. | **Simple Mode** *(default)* |
| **Fleet Operator / Shah Alam Team** | 2–20+ machines | Wastes fuel on unnecessary trips, misses early cooling faults until stock spoils, struggles to allocate scarce warehouse stock across stops. | **Fleet Mode** *(progressive scale)* |

---

## 2. Functional Requirements (FR)

### FR-1. Bilingual Mobile-First Experience (EN / BM)
- Full English (`en`) and Bahasa Melayu (`ms`) toggle persisted in user settings.
- Plain, non-technical owner copy everywhere (*Stock, Restock, Next visit, Needs attention, Saved, RM 25*) — never expose raw ML/dev jargon in the UI.
- All views must handle 4 states honestly: `loading`, `empty`, `error`, and `success`.

### FR-2. Simple Mode (1-Machine Default Flow)
- **Home (`/`):** Single clear **Next Visit** card showing recommended restock timing, urgent low-stock items, and active machine health warnings.
- **30-Second Visual Slot Grid (`/machines`):** Phone-friendly grid with `+ / -` stock steppers, *"Ran empty earlier?"* stockout toggle, and 1-tap health issue report.
- **Auto Shopping & Car-Boot Packing List (`/shopping`):** Aggregates recommended replenishment units + estimated RM wholesale cost, highlights slow-mover swap tips, and provides **1-Tap Share to WhatsApp**.

### FR-3. Authentication, Onboarding & Multi-Owner Isolation
- Supabase Email/Password sign-in, sign-up, and guided **Add First Machine** onboarding wizard.
- Strict multi-owner data isolation across all 11 database tables via Supabase RLS (`auth.uid() = owner_id`).

### FR-4. Decision Engine & Honest ML Forecasting (`ml/` + `backend/app/decision_engine/`)
- **Zero training-serving skew:** `ml/train.py` and `predictor.py` must share the exact same 8 leak-free temporal features (`lag_1d`, `lag_7d`, `rolling_mean_7d`, `rolling_std_7d`, `day_of_week`, `is_weekend`, `dow_sin`, `dow_cos`) via `features.py`.
- **Quantile Forecasting:** LightGBM Quantile models (`P50`, `P80`, `P90`) with monotonic ordering (`P50 <= P80 <= P90`) and serialized `.joblib` artefacts `< 2 MB`.
- **Newsvendor Replenishment Policy:**
  - Critical fractile $\alpha^*$ clamped to `[0.50, 0.90]`.
  - Independent-day $\sqrt{H}$ horizon spread scaling.
  - Capacity-bounded order quantity: `0 <= Q* <= capacity - current_stock`.
  - Piecewise-quantile RM shortage risk proxy.
- **Per-Slot Cold-Start Honesty:** Slots without sufficient history fall back cleanly to `cold_start_prior` and report `slot_inference_mode` explicitly (never falsely labeled as calibrated ML; machine reports `"hybrid"` when mixed).
- **Analytics Endpoints:** Serve real counterfactual replay metrics (`GET /api/v1/decision/evaluation`) and per-SKU forecast curves (`GET /api/v1/decision/forecast-series/{machine_id}/{sku_code}`).

### FR-5. Real EVA-DTS `.DEX` & `.CSV` Ingestion
- Upload and parse real `.DEX` audit files and `.CSV` sales files in pure Python (`dex_parser.py`).
- Extract slot stock/sales counts and detect rule-based machine faults (`health_rules.py`, explicitly labeled rule-based — never mislabeled as ML), including `COMPRESSOR_TEMP_DRIFT` (`4.2°C → 7.4°C` → `1x RELAY-C12`, `RM 280` risk).

### FR-6. Scarcity-Aware Fleet Route Optimization & Shah Alam Map (`/fleet`)
- Interactive Leaflet map displaying the 20-machine Shah Alam demo fleet (`supabase/seed/`).
- Pure-Python Haversine + Nearest-Neighbor + 2-Opt + Detour-Bundling + Scarcity solver (`route_optimizer.py`) that bundles preventive repair stops with refills and prioritizes higher-margin stops when warehouse stock is tight, reporting shortages explicitly.

### FR-7. Human-in-the-Loop Approvals & Audit Trail
- **Tier 1 (`<= RM 350`):** Auto-approved and logged.
- **Tier 2 (`> RM 350`):** Held for 1-click owner approval/rejection (`POST /api/v1/ops/approvals/{id}/decide`).
- Every approval decision writes an immutable record to append-only `audit_logs`.

### FR-8. Model Transparency & Fleet Benchmark Insights (`/insights`)
- Recharts visualizations showing forecast vs. actual curves, counterfactual policy comparison (VendraLoop vs. Naive/Static baselines), and the 20-machine Shah Alam benchmark explicitly tagged `provenance: "simulated_shah_alam_benchmark"`.

---

## 3. Non-Functional Requirements (NFR)

| ID | Requirement | Target / Constraint |
| --- | --- | --- |
| **NFR-1** | **Hosting & Cost** | 100% free tier: **Vercel** (React/Vite frontend), **Render** (FastAPI Docker backend, 512 MB RAM), **Supabase** (PostgreSQL + Auth). |
| **NFR-2** | **ML Artefact Size** | Total serialized `.joblib` models `< 2 MB` so Render boots fast within 512 MB RAM. |
| **NFR-3** | **Scientific & Data Honesty** | Strictly separate **Tier 1** (real Kaggle Central NJ sales), **Tier 2** (counterfactual replay), and **Tier 3** (Malaysian cold-start pilot). Never fabricate live profits or claim finite-sample conformal guarantees on time series. |
| **NFR-4** | **Type Safety & Maintainability** | Strict TypeScript (zero `any`), Pydantic v2 (zero `Any`), docstrings/JSDoc on public symbols, KISS/YAGNI/DRY. |
| **NFR-5** | **Security & Privacy** | Follow `SECURITY.md`: server-side JWT + Supabase RLS, zero leaked secrets/stack traces, PDPA-conscious data handling. |
| **NFR-6** | **Verification & Traceability** | All PRs pass `pytest -v`, `npm run typecheck`, `npm run lint`, `npm test`, and reference `Jira: VEN-XX`. |

---

## 4. Required Demo Flows (Shah Alam Hackathon Showcase)

1. **Flow A — Solo Owner 30-Second Restock (Simple Mode):** Sign in → update stock on Visual Slot Grid → get cold-start/ML restock recommendation → share Car-Boot Packing List to WhatsApp.
2. **Flow B — Fleet Preventive Repair & Scarcity Route (Fleet Mode):** Upload `.DEX` cooling-drift file (`COMPRESSOR_TEMP_DRIFT`, `4.2°C → 7.4°C`) → optimize Shah Alam route bundling `1x RELAY-C12` + scarce warehouse stock → inspect Leaflet route map.
3. **Flow C — Tier 2 Governance & Model Honesty:** Trigger `> RM 350` replenishment → approve with 1 click → verify immutable `audit_logs` entry → inspect Recharts evaluation & simulated benchmark transparency on `/insights`.

---

## 5. Strictly Out of Scope (Do Not Build)

- IoT hardware integration or live MDB/DEX telemetry dongles (VendraLoop is hardware-free).
- Real payment gateway / FPX checkout or supplier ERP integration.
- LLMs, chatbots, PyTorch/deep learning, microservices, Redis, Kafka, Celery, MLflow, or C++ OR-Tools.

---

## 6. Hackathon Schedule Guardrails

- **Build Week:** `1 Dec – 6 Dec 2026`
- **Code Freeze:** `6 Dec 2026, 12:00 PM`
- **Buffer & Video Proof (`docs/DEMO_PROOF.md`):** `7 Dec 2026`
- **Final Submission Deadline:** `8 Dec 2026, 12:00 PM`
