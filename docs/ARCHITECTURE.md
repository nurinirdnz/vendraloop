# VendraLoop System Architecture

## Overview
VendraLoop is a modular monolith structured as a monorepo with clear boundaries between the mobile-first web client, the Python FastAPI server, the offline ML pipeline, and Supabase PostgreSQL.

## Architectural Boundaries
1. **Frontend (`apps/web/`):** React + TypeScript + Vite + Tailwind CSS. Connects to **Supabase Auth & PostgreSQL (with RLS)** for standard owner-scoped CRUD (`machines`, `slots`, `restock_logs`, `health_issues`) and calls **FastAPI (`/api/v1`)** for server-side intelligence and operational workflows.
2. **Backend (`backend/`):** Python 3.11 + FastAPI + Pydantic v2.
   - `core/`: Settings validation, structured JSON logging with `X-Request-ID`, CORS, and user-safe error envelopes.
   - `decision_engine/`: Online demand inference (trained LightGBM quantile artefacts when available, Empirical-Bayes cold-start priors otherwise), Newsvendor critical-fractile sizing, and live monitoring.
   - `ops/`: Risk-tiered approval evaluation (`<= RM 350` Tier 1 auto vs. Tier 2 owner approval) and typed contracts for Phase 2 `.DEX` ingestion and combined route optimisation.
   - `db/`: Server-side Supabase REST client (using `SUPABASE_SERVICE_ROLE_KEY`) with an in-memory fallback for local tests and non-blocking `prediction_logs` writes via `BackgroundTasks`.
3. **Offline ML Pipeline (`ml/`):** Strictly separated from live inference. Handles Kaggle transaction preprocessing (zero-filled daily panels, `shift(1)` leak-free lags, chronological 60/20/20 splits), Split Conformal calibration helpers, LightGBM quantile training, and counterfactual inventory replay evaluation.
4. **Database (`supabase/`):** Single source of truth in `supabase/migrations/` defining all 10 relational tables and strict `auth.uid() = owner_id` Row-Level Security policies.
