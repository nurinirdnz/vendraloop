# VendraLoop — Base System

VendraLoop is a mobile-first vending machine management and decision-support web application built for Malaysian vending machine owners (designed to work simply for 1 machine and scale to 20+ machines).

## What Is Included in This Base System
- **Frontend (`apps/web/`):** React, TypeScript, Vite, Tailwind CSS v4, React Router, Supabase Auth client foundation, centralised API client, live backend health check, Decision Engine verification panel, and English / Bahasa Melayu (`en` / `ms`) support.
- **Backend (`backend/`):** Python 3.11 + FastAPI + Pydantic v2 with `/api/v1/health`, `/api/v1/ready`, structured JSON logging, user-safe bilingual error envelopes, CORS, risk-tiered approval evaluation, and the **VendraLoop Intelligent Decision Engine** (`/api/v1/decision/recommend`, `/api/v1/decision/monitoring`).
- **Offline ML Foundation (`ml/`):** Leak-free temporal preprocessing, Split Conformal calibration helpers, LightGBM Quantile training CLI, counterfactual inventory replay evaluator, and honest `MODEL_CARD.md` (untrained in Phase 1).
- **Database (`supabase/`):** Reproducible PostgreSQL migrations for all 10 tables plus strict Row-Level Security (RLS) policies and MYR Shah Alam development seed data.
- **Fixtures & CI (`sample-data/`, `.github/workflows/ci.yml`, `render.yaml`, `docker-compose.yml`):** Sample EVA-DTS `.dex` and `.csv` files, deployment blueprints, and automated CI checks.

## Quick Start
See [docs/DEVELOPMENT_GUIDE.md](docs/DEVELOPMENT_GUIDE.md) for local setup, environment variables, and verification commands.
