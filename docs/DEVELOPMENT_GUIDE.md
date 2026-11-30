# VendraLoop Development Guide

## Prerequisites
- Python 3.11+
- Node.js 20+ (tested on Node 24) and npm
- Optional: Supabase project (for live PostgreSQL + Auth)

## 1. Run Backend Locally
```bash
cd backend
python -m venv .venv
# Windows: .\.venv\Scripts\activate   |   macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --port 8000
```
- API Docs: `http://localhost:8000/docs`
- Health check: `http://localhost:8000/api/v1/health`

## 2. Run Frontend Locally
```bash
cd apps/web
npm install
cp .env.example .env
npm run dev
```
- Web App: `http://localhost:5173`

## 3. Run Automated Verification
```bash
# Backend & Decision Engine tests
cd backend && pytest -v

# Frontend typecheck, lint, unit tests, and production build
cd apps/web && npm run typecheck && npm run lint && npm test && npm run build
```

## 4. What Requires Real Supabase Credentials
- Live user sign-in / sign-up in `apps/web` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
- Persisting `prediction_logs` to remote PostgreSQL (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` on backend).
- Without those keys, local development and all automated tests run cleanly using safe unconfigured status reporting and the in-memory prediction log store.
