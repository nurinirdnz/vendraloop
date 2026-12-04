"""Live verification harness for Supabase 10-table RLS isolation and Render ops endpoints (VEN-35).

Usage (reads credentials from environment variables; never prints secrets):
    python backend/scripts/verify_live_rls_and_ops.py

Required env vars for Supabase RLS two-account verification:
    SUPABASE_URL
    SUPABASE_ANON_KEY
    TEST_USER_A_EMAIL / TEST_USER_A_PASSWORD
    TEST_USER_B_EMAIL / TEST_USER_B_PASSWORD

Optional env vars:
    SUPABASE_SERVICE_ROLE_KEY   (if set, seeds & cleans up a `prediction_logs` row for User A to verify User B sees 0 rows)
    RENDER_API_BASE_URL         (e.g. https://vendraloop-api.onrender.com)

Note:
    Because `audit_logs` is append-only (UPDATE and DELETE are blocked by RLS), running this harness
    leaves a single `rls_probe` audit row in `audit_logs`, and the Render check approves a synthetic
    dispatch plan. Prefer running against a staging/test project or expect that probe audit entry.
"""

from __future__ import annotations

import os
import sys
import uuid
from dataclasses import dataclass
from typing import Any

import httpx

ALL_10_TABLES: tuple[str, ...] = (
    "machines",
    "slots",
    "sales_logs",
    "restock_logs",
    "health_issues",
    "dispatch_plans",
    "approvals",
    "audit_logs",
    "dex_uploads",
    "prediction_logs",
)


@dataclass(frozen=True)
class AuthenticatedSession:
    user_id: str
    access_token: str


def _sign_in_password(
    client: httpx.Client,
    supabase_url: str,
    anon_key: str,
    email: str,
    password: str,
) -> AuthenticatedSession:
    """Authenticate an email/password test user via Supabase Auth and return their session token."""
    resp = client.post(
        f"{supabase_url.rstrip('/')}/auth/v1/token?grant_type=password",
        headers={
            "apikey": anon_key,
            "Content-Type": "application/json",
        },
        json={"email": email, "password": password},
    )
    if resp.status_code != 200:
        raise RuntimeError(f"Supabase password sign-in failed with HTTP {resp.status_code}")
    payload = resp.json()
    return AuthenticatedSession(
        user_id=str(payload["user"]["id"]),
        access_token=str(payload["access_token"]),
    )


def _rest_headers(api_key: str, token: str, prefer: str = "return=representation") -> dict[str, str]:
    """Build PostgREST authorization headers for either an authenticated user JWT or service_role key."""
    return {
        "apikey": api_key,
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
        "Prefer": prefer,
    }


def verify_supabase_rls_two_accounts(
    client: httpx.Client,
    supabase_url: str,
    anon_key: str,
    user_a: AuthenticatedSession,
    user_b: AuthenticatedSession,
    service_role_key: str = "",
) -> None:
    """Verify User B sees 0 rows of User A across all 10 tables and audit_logs is append-only."""
    base = f"{supabase_url.rstrip('/')}/rest/v1"
    tag = uuid.uuid4().hex[:8]
    machine_id = str(uuid.uuid4())
    slot_id = str(uuid.uuid4())
    sales_id = str(uuid.uuid4())
    restock_id = str(uuid.uuid4())
    issue_id = str(uuid.uuid4())
    plan_id = str(uuid.uuid4())
    approval_id = str(uuid.uuid4())
    audit_id = str(uuid.uuid4())
    dex_id = str(uuid.uuid4())
    pred_id = str(uuid.uuid4())
    pred_seeded = False

    seed_rows: list[tuple[str, str, dict[str, Any]]] = [
        (
            "machines",
            machine_id,
            {
                "id": machine_id,
                "owner_id": user_a.user_id,
                "machine_code": f"RLS-{tag.upper()}",
                "name": f"RLS Probe {tag}",
                "location_name": "Seksyen 7 Commercial Centre",
                "district": "Shah Alam",
                "lat": 3.0738,
                "lng": 101.5183,
                "status": "active",
            },
        ),
        (
            "slots",
            slot_id,
            {
                "id": slot_id,
                "owner_id": user_a.user_id,
                "machine_id": machine_id,
                "selection_code": "101",
                "sku_code": "SKU-ISOTONIC",
                "product_name": "Isotonic Drink 325ml",
                "category": "chilled_beverage",
                "capacity": 20,
                "current_stock": 10,
                "wholesale_cost_rm": 1.35,
                "retail_price_rm": 3.00,
                "empty_earlier_flag": False,
            },
        ),
        (
            "sales_logs",
            sales_id,
            {
                "id": sales_id,
                "owner_id": user_a.user_id,
                "machine_id": machine_id,
                "slot_id": slot_id,
                "sku_code": "SKU-ISOTONIC",
                "units_sold": 3,
                "revenue_rm": 9.00,
                "source": "manual",
            },
        ),
        (
            "restock_logs",
            restock_id,
            {
                "id": restock_id,
                "owner_id": user_a.user_id,
                "machine_id": machine_id,
                "slot_id": slot_id,
                "sku_code": "SKU-ISOTONIC",
                "units_added": 5,
                "stock_before": 5,
                "stock_after": 10,
                "restock_cost_rm": 6.75,
                "notes": "RLS probe restock",
            },
        ),
        (
            "health_issues",
            issue_id,
            {
                "id": issue_id,
                "owner_id": user_a.user_id,
                "machine_id": machine_id,
                "issue_type": "cooling",
                "severity": "moderate",
                "status": "open",
                "description": "RLS probe cooling drift",
            },
        ),
        (
            "dispatch_plans",
            plan_id,
            {
                "id": plan_id,
                "owner_id": user_a.user_id,
                "plan_date": "2026-12-03",
                "tier": "tier_1_auto",
                "status": "draft",
                "total_stops": 1,
                "total_distance_km": 12.40,
                "estimated_cost_rm": 48.00,
                "plan_payload": {"probe": tag},
            },
        ),
        (
            "approvals",
            approval_id,
            {
                "id": approval_id,
                "owner_id": user_a.user_id,
                "dispatch_plan_id": plan_id,
                "action_type": "routine_restock",
                "estimated_cost_rm": 48.00,
                "status": "pending",
                "matched_rules": [],
                "owner_summary_en": "RLS probe approval",
                "owner_summary_ms": "Kelulusan ujian RLS",
            },
        ),
        (
            "audit_logs",
            audit_id,
            {
                "id": audit_id,
                "owner_id": user_a.user_id,
                "actor": "owner",
                "event_type": "rls_probe",
                "summary": f"RLS probe {tag}",
                "payload": {"probe": tag},
            },
        ),
        (
            "dex_uploads",
            dex_id,
            {
                "id": dex_id,
                "owner_id": user_a.user_id,
                "machine_id": machine_id,
                "filename": f"probe_{tag}.dex",
                "file_format": "dex",
                "record_count": 1,
                "warning_count": 0,
                "parsed_summary": {"probe": tag},
            },
        ),
    ]

    try:
        # 1. Insert User A rows across the 9 user-writable tables
        for table, _, row in seed_rows:
            ins = client.post(
                f"{base}/{table}",
                headers=_rest_headers(anon_key, user_a.access_token),
                json=row,
            )
            assert ins.status_code in (200, 201), f"User A insert into {table} failed: {ins.status_code} {ins.text}"

        # 2. Query as User B across those 9 tables -> must return 0 rows
        for table, row_id, _ in seed_rows:
            sel = client.get(
                f"{base}/{table}?id=eq.{row_id}&select=id",
                headers=_rest_headers(anon_key, user_b.access_token),
            )
            assert sel.status_code == 200, f"User B select on {table} unexpected status: {sel.status_code}"
            rows = sel.json()
            assert rows == [], f"RLS LEAK on {table}: User B saw {len(rows)} row(s) belonging to User A!"
            print(f"[PASS] RLS isolation verified on `{table}`: User B received 0 rows.")

        # 3. Verify `audit_logs` is strictly append-only (UPDATE & DELETE disallowed even for User A)
        upd = client.patch(
            f"{base}/audit_logs?id=eq.{audit_id}",
            headers=_rest_headers(anon_key, user_a.access_token),
            json={"summary": "tampered"},
        )
        assert upd.status_code in (200, 204, 403), f"Unexpected audit_logs UPDATE status: {upd.status_code}"
        if upd.status_code == 200:
            assert upd.json() == [], "RLS BREACH: audit_logs allowed UPDATE!"

        dlt = client.delete(
            f"{base}/audit_logs?id=eq.{audit_id}",
            headers=_rest_headers(anon_key, user_a.access_token),
        )
        assert dlt.status_code in (200, 204, 403), f"Unexpected audit_logs DELETE status: {dlt.status_code}"
        if dlt.status_code == 200:
            assert dlt.json() == [], "RLS BREACH: audit_logs allowed DELETE!"
        print("[PASS] Append-only enforcement verified on `audit_logs` (UPDATE & DELETE blocked).")

        # 4. Verify `prediction_logs` enforces backend-only writes and owner-only read isolation
        pred_row = {
            "id": pred_id,
            "owner_id": user_a.user_id,
            "machine_id": machine_id,
            "sku_code": "SKU-ISOTONIC",
            "model_version": "rls-probe",
            "inference_mode": "cold_start_prior",
            "predicted_daily_p50": 2.0,
            "predicted_daily_p80": 3.0,
            "predicted_daily_p90": 4.0,
            "predicted_days_left": 5.0,
            "inference_latency_ms": 1.2,
        }
        pred_ins = client.post(
            f"{base}/prediction_logs",
            headers=_rest_headers(anon_key, user_a.access_token),
            json=pred_row,
        )
        assert pred_ins.status_code in (401, 403), (
            f"Expected 401/403 for direct INSERT into prediction_logs, got {pred_ins.status_code}"
        )

        if service_role_key:
            srv_ins = client.post(
                f"{base}/prediction_logs",
                headers=_rest_headers(service_role_key, service_role_key),
                json=pred_row,
            )
            assert srv_ins.status_code in (200, 201), (
                f"service_role insert into prediction_logs failed: {srv_ins.status_code} {srv_ins.text}"
            )
            pred_seeded = True

            pred_sel_a = client.get(
                f"{base}/prediction_logs?id=eq.{pred_id}&select=id",
                headers=_rest_headers(anon_key, user_a.access_token),
            )
            assert pred_sel_a.status_code == 200 and len(pred_sel_a.json()) == 1, (
                "User A could not read own prediction_logs row!"
            )

            pred_sel_b = client.get(
                f"{base}/prediction_logs?id=eq.{pred_id}&select=id",
                headers=_rest_headers(anon_key, user_b.access_token),
            )
            assert pred_sel_b.status_code == 200 and pred_sel_b.json() == [], (
                "RLS LEAK on prediction_logs: User B saw User A's row!"
            )
            print("[PASS] Read-only RLS isolation verified on `prediction_logs` (seeded via service_role; User A sees 1, User B sees 0).")
        else:
            pred_sel = client.get(
                f"{base}/prediction_logs?select=id&limit=1",
                headers=_rest_headers(anon_key, user_b.access_token),
            )
            assert pred_sel.status_code == 200 and pred_sel.json() == []
            print("[PASS] Read-only RLS isolation verified on `prediction_logs` (direct INSERT blocked; set SUPABASE_SERVICE_ROLE_KEY to seed a probe row).")

    finally:
        # Clean up mutable probe rows owned by User A (reverse FK order; audit_logs stays append-only)
        if pred_seeded and service_role_key:
            client.delete(
                f"{base}/prediction_logs?id=eq.{pred_id}",
                headers=_rest_headers(service_role_key, service_role_key),
            )
        for table, row_id, _ in reversed(seed_rows):
            if table == "audit_logs":
                continue
            client.delete(
                f"{base}/{table}?id=eq.{row_id}",
                headers=_rest_headers(anon_key, user_a.access_token),
            )


def verify_live_render_ops_endpoints(
    client: httpx.Client,
    render_base_url: str,
    valid_token: str,
) -> None:
    """Verify live Render HTTPS operational endpoints with valid and invalid JWTs."""
    api = f"{render_base_url.rstrip('/')}/api/v1/ops"
    invalid_headers = {"Authorization": "Bearer invalid.jwt.token"}
    valid_headers = {"Authorization": f"Bearer {valid_token}"}

    # 1. GET /ops/benchmark
    bench = client.get(f"{api}/benchmark")
    assert bench.status_code == 200, f"GET /ops/benchmark failed: {bench.status_code}"
    bench_body = bench.json()
    assert bench_body["provenance"] == "simulated_shah_alam_benchmark"
    assert len(bench_body["policies"]) == 4
    print("[PASS] Live GET /api/v1/ops/benchmark verified (4 policies, simulated provenance).")

    # 2. POST /ops/ingest/dex (invalid JWT with persist=true -> 401, valid JWT persist=false -> 200)
    dex_payload = {
        "machine_id": "vm-08",
        "filename": "probe.dex",
        "raw_content": "DXS*9259610001*VA*V0/6*1\nPA1*A1*350*100PLUS*12\nEA1*E01*20261201*143000*2\nEA2*E01*1*0*COOLING_DRIFT*1\nDXE*1*1",
        "persist": True,
    }
    dex_unauth = client.post(f"{api}/ingest/dex", headers=invalid_headers, json=dex_payload)
    assert dex_unauth.status_code == 401, f"Expected 401 for invalid JWT on ingest/dex, got {dex_unauth.status_code}"

    dex_ok = client.post(
        f"{api}/ingest/dex",
        headers=valid_headers,
        json={**dex_payload, "persist": False},
    )
    assert dex_ok.status_code == 200, f"Expected 200 for valid JWT on ingest/dex, got {dex_ok.status_code}"
    print("[PASS] Live POST /api/v1/ops/ingest/dex verified (401 invalid JWT, 200 valid JWT).")

    # 3. POST /ops/routes/plan (invalid JWT -> 401, valid JWT -> 200)
    route_payload = {
        "depot_lat": 3.0825,
        "depot_lng": 101.5590,
        "stops": [
            {
                "machine_id": "vm-01",
                "machine_name": "UiTM Shah Alam",
                "lat": 3.0738,
                "lng": 101.5183,
                "total_stockout_regret_rm": 42.0,
                "health_downtime_risk_rm": 0.0,
                "total_recommended_units": 12,
                "sku_demands": {"100PLUS_325ML": 12},
                "unit_margin_by_sku_rm": {"100PLUS_325ML": 1.4},
            }
        ],
    }
    route_unauth = client.post(f"{api}/routes/plan", headers=invalid_headers, json=route_payload)
    assert route_unauth.status_code == 401, f"Expected 401 for invalid JWT on routes/plan, got {route_unauth.status_code}"

    route_ok = client.post(f"{api}/routes/plan", headers=valid_headers, json=route_payload)
    assert route_ok.status_code == 200, f"Expected 200 for valid JWT on routes/plan, got {route_ok.status_code}"
    plan_id = route_ok.json()["approval_evaluation"]["plan_id"]
    print("[PASS] Live POST /api/v1/ops/routes/plan verified (401 invalid JWT, 200 valid JWT).")

    # 4. POST /ops/approvals/decide (invalid JWT -> 401, valid JWT -> 200)
    decide_payload = {
        "approval_id": plan_id,
        "decision": "approved",
        "operator_note": "VEN-35 live Render integration check",
    }
    decide_unauth = client.post(f"{api}/approvals/decide", headers=invalid_headers, json=decide_payload)
    assert decide_unauth.status_code == 401, f"Expected 401 for invalid JWT on approvals/decide, got {decide_unauth.status_code}"

    decide_ok = client.post(f"{api}/approvals/decide", headers=valid_headers, json=decide_payload)
    assert decide_ok.status_code == 200, f"Expected 200 for valid JWT on approvals/decide, got {decide_ok.status_code}"
    print("[PASS] Live POST /api/v1/ops/approvals/decide verified (401 invalid JWT, 200 valid JWT).")


def main() -> int:
    """Run live Supabase RLS isolation checks and optional Render ops verification."""
    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    anon_key = os.getenv("SUPABASE_ANON_KEY", "").strip()
    service_role_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    user_a_email = os.getenv("TEST_USER_A_EMAIL", "").strip()
    user_a_pass = os.getenv("TEST_USER_A_PASSWORD", "").strip()
    user_b_email = os.getenv("TEST_USER_B_EMAIL", "").strip()
    user_b_pass = os.getenv("TEST_USER_B_PASSWORD", "").strip()
    render_url = os.getenv("RENDER_API_BASE_URL", "").strip()

    if not all([supabase_url, anon_key, user_a_email, user_a_pass, user_b_email, user_b_pass]):
        print(
            "Missing required live verification env vars: "
            "SUPABASE_URL, SUPABASE_ANON_KEY, TEST_USER_A_EMAIL, TEST_USER_A_PASSWORD, "
            "TEST_USER_B_EMAIL, TEST_USER_B_PASSWORD.",
            file=sys.stderr,
        )
        return 2

    with httpx.Client(timeout=25.0) as client:
        user_a = _sign_in_password(client, supabase_url, anon_key, user_a_email, user_a_pass)
        user_b = _sign_in_password(client, supabase_url, anon_key, user_b_email, user_b_pass)
        verify_supabase_rls_two_accounts(
            client,
            supabase_url,
            anon_key,
            user_a,
            user_b,
            service_role_key=service_role_key,
        )

        if render_url:
            verify_live_render_ops_endpoints(client, render_url, user_a.access_token)
        else:
            print("[SKIP] RENDER_API_BASE_URL not set; skipped live Render HTTPS checks.")

    print("ALL VEN-35 LIVE VERIFICATION CHECKS PASSED.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
