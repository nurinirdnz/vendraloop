# SECURITY.md — VendraLoop

Security rules and threat model for **VendraLoop**. AI assistants and contributors: apply this file to every change that touches FastAPI routes, Supabase auth/RLS, database queries, DEX/CSV file uploads, approval workflows, React/Leaflet rendering, deployment config, or dependencies.

---

## 1. What We Protect

| Asset | Why it matters |
| --- | --- |
| Owner account & business data (`machines`, `sales_logs`, `restock_logs`, `dispatch_plans`) | Contains Malaysian vending owners' revenue, margins, machine locations, and operational history. Covered by Malaysia's PDPA 2010. |
| `SUPABASE_SERVICE_ROLE_KEY` | Bypasses Row-Level Security (RLS) on all 15 app tables. Leak = full database compromise across all owners. |
| User JWTs (`Authorization: Bearer ...`) | Grants authenticated access to an owner's machines, approvals, and audit logs. |
| Approval decisions & `audit_logs` | Controls high-value replenishment spend (`> RM 350`) and provides the accountability trail for human-in-the-loop governance. |
| Uploaded `.DEX` and `.CSV` files | External untrusted input parsed by the backend; malformed files can cause crashes, memory exhaustion, or data corruption. |

---

## 2. Trust Boundaries

```text
Owner Browser (Vercel / React) ──HTTPS + JWT──> FastAPI Backend (Render) ──> Supabase PostgreSQL (RLS)
      │                                                   ▲
      │ (untrusted forms, DEX/CSV uploads)                │ (read-only .joblib ML artefacts)
      └───────────────────────────────────────────────────┘
```

Everything arriving from the browser, query parameters, JSON bodies, or `.DEX`/`.CSV` uploads is **untrusted** until validated server-side.

---

## 3. Threats Specific to VendraLoop & How We Handle Them

### T1. Missing Server-Side Authorization & Cross-Owner Access (IDOR / RLS Bypass)
Any API endpoint can be called directly with `curl` or Postman even if the UI hides a button.

- Every server-side write endpoint verifies the caller's Supabase JWT in `backend/app/core/auth.py` — never rely on frontend route guards alone.
- All 15 app tables in the `public` schema enforce strict Row-Level Security (`auth.uid() = owner_id`).
- Never trust an `owner_id` sent in a request body for write/delete operations; always derive or verify `owner_id` from the authenticated JWT.

### T2. `SUPABASE_SERVICE_ROLE_KEY` Privilege Escalation
The service-role key bypasses Supabase RLS completely.

- **Never** expose `SUPABASE_SERVICE_ROLE_KEY` to `apps/web/` (never prefix with `VITE_`). Only `VITE_SUPABASE_ANON_KEY` belongs in the browser.
- On the backend, use the service-role key only where strictly required (e.g., server-side audit/prediction logging) and **always scope every query explicitly** to the verified `owner_id` and valid `machines.id` UUID.
- Document why any service-role call is needed and what ownership check protects it.

### T3. Malicious or Malformed `.DEX` / `.CSV` Uploads
Untrusted audit files may be oversized, deeply malformed, or contain spreadsheet formula characters.

- Validate file type, encoding, and maximum size before parsing; reject invalid input with a clean `422` bilingual error envelope.
- Parse `.DEX` and `.CSV` strictly in pure Python (`dex_parser.py`) — never use `eval()`, `exec()`, `pickle`, or shell commands on uploaded content.
- Enforce Pydantic bounds on all parsed fields (e.g., `current_stock >= 0`, `capacity >= 1`, bounded list lengths such as `recent_daily_sales` max 14 entries).

### T4. Excessive Agency / Approval Bypass (Financial Safety)
An automated ML recommendation must never silently authorize high-value spend.

- **Hard rule:** Tier 1 (`<= RM 350`) may auto-queue; Tier 2 (`> RM 350`) **always requires explicit human owner approval** enforced server-side in `approval_policy.py` + `ops_repo.py` (never only in the UI).
- Replenishment quantities are strictly bounded by physical slot capacity (`0 <= Q* <= capacity - current_stock`).
- Every approval or rejection writes an immutable row to `audit_logs` (append-only — no `UPDATE` or `DELETE` policy).

### T5. Cross-Tenant Leakage via Global Mutable State
Render serves requests for multiple owners from the same Python process.

- **No module-level mutable per-user caches or dicts** (e.g., `USER_CACHE = {}`) in `backend/app/`.
- `app.state.predictor` holds read-only LightGBM `.joblib` weights only; all owner-specific state lives in Supabase keyed by `owner_id`.

### T6. Secrets & Error Information Leakage
- Store secrets only in Render / Vercel dashboards (`sync: false` in `render.yaml`) and local `.env` files (gitignored via `.gitignore`).
- Never commit `.env`, real keys, or real personal data to Git or paste them in chat.
- Global error handlers (`backend/app/core/errors.py`) and `/api/v1/ready` must return user-safe bilingual messages only — **never expose stack traces, secret keys, JWTs, or internal file paths**.
- Logs (`backend/app/core/logging.py`) record `request_id`, route, status code, and latency — never log `Authorization` headers, API keys, or raw passwords.

### T7. CORS & Origin Hygiene
- `ALLOWED_ORIGINS` must list exact frontend origins (e.g., `https://vendraloop.vercel.app,http://localhost:5173`). Never use `*` together with `allow_credentials=True`.
- `config.py` strips trailing slashes from `ALLOWED_ORIGINS` to avoid silent browser CORS mismatches.

### T8. Unsafe Rendering (XSS) in React & Leaflet
- Never use `dangerouslySetInnerHTML` or raw HTML string interpolation for machine names, product names, health notes, or DEX text.
- Render all user-supplied and API-supplied strings through React JSX escaping and safe Leaflet text components.

### T9. Supply Chain & Dependencies
- Keep dependencies minimal and pinned (`backend/requirements.txt`, `apps/web/package-lock.json`).
- Respect `AGENTS.md` strict exclusions (no unapproved heavy wheels, Node servers, or random third-party scripts).
- Run `npm audit --omit=dev` (frontend) and `pytest -v` (backend) before release.

---

## 4. Security Checks We Run

| When | What |
| --- | --- |
| Every commit (local) | `pytest -v` (`backend/`), `npm run typecheck && npm run lint && npm test` (`apps/web/`) |
| Every PR (CI) | GitHub Actions backend & frontend test/build checks + PR security checklist below |
| Before code freeze (6 Dec) | Verify Supabase RLS policies across two test owner accounts, verify `/api/v1/ready` hides secrets, run `npm audit --omit=dev` |

---

## 5. PR Security Checklist (Copy into PR Description)

- [ ] No secrets, tokens, `.env` files, or real personal data committed
- [ ] New/changed backend write endpoints verify Supabase JWT and owner scope server-side
- [ ] No `SUPABASE_SERVICE_ROLE_KEY` or secret env var exposed in `apps/web/`
- [ ] All external inputs (JSON, `.DEX`, `.CSV`) validated with Pydantic bounds
- [ ] Tier 2 orders (`> RM 350`) require server-side owner approval and log to append-only `audit_logs`
- [ ] No module-level mutable per-user state in FastAPI
- [ ] Error responses and `/api/v1/ready` expose no secrets or stack traces
- [ ] No `dangerouslySetInnerHTML` on untrusted strings
- [ ] `pytest -v`, `npm run typecheck`, `npm run lint`, and `npm test` pass

---

## 6. Minimum Security Test Cases

Maintain automated tests covering at least:
1. **Secret-safe readiness:** `/api/v1/ready` never leaks `SUPABASE_SERVICE_ROLE_KEY` or Python tracebacks even when the database is unreachable (`backend/tests/test_health.py`).
2. **CORS normalization:** Only configured origins are allowed; trailing slashes do not break valid origins (`backend/tests/test_health.py`).
3. **Validation envelope:** Malformed payloads return `422` with bilingual user-safe messages and no stack trace (`backend/tests/test_errors.py`).
4. **Approval boundary:** Orders `> RM 350` require `owner_approval` and cannot auto-execute (`backend/tests/test_ops.py`).
5. **Unauthenticated writes:** Protected write endpoints reject missing/invalid JWTs with `401` (`backend/tests/test_ops.py`).

---

## 7. Reporting a Security Issue

Found a vulnerability or leaked credential? Do **not** open a public issue or paste the secret in group chat. Message the Team Lead (**Nurin**) directly, rotate any exposed key immediately, and fix it on a private branch.
