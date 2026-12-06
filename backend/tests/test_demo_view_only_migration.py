"""Checks the shared demo account view-only migration (text-level, like the other migration tests)."""

import re
from pathlib import Path

MIGRATION = (
    Path(__file__).resolve().parents[2] / "supabase" / "migrations" / "202612060001_demo_account_view_only.sql"
)

OWNER_TABLES = {
    "machines", "slots", "sales_logs", "restock_logs", "health_issues", "customer_reports",
    "dispatch_plans", "approvals", "audit_logs", "dex_uploads", "owner_settings",
    "notifications", "notification_preferences", "push_subscriptions",
}


def _sql() -> str:
    return MIGRATION.read_text(encoding="utf-8")


def test_blocks_every_owner_table_but_not_forecast_logs() -> None:
    sql = _sql()
    listed = set(re.findall(r"'(\w+)'", sql.split("FOREACH v_table IN ARRAY ARRAY[", 1)[1].split("]", 1)[0]))
    assert listed == OWNER_TABLES
    assert "prediction_logs'" not in sql
    assert "BEFORE INSERT OR UPDATE OR DELETE" in sql


def test_refuses_changes_with_a_clear_permission_error_and_checks_old_and_new_owner() -> None:
    sql = _sql()
    assert "ERRCODE = '42501'" in sql
    assert "ARRAY[OLD.owner_id, NEW.owner_id]" in sql


def test_list_of_demo_accounts_is_private_and_bypass_is_explicit() -> None:
    sql = _sql()
    assert "REVOKE ALL ON demo_readonly.accounts FROM PUBLIC, anon, authenticated" in sql
    assert "REVOKE ALL ON FUNCTION public.block_demo_account_changes() FROM PUBLIC, anon, authenticated" in sql
    assert "current_setting('vendraloop.allow_demo_changes', TRUE) = 'on'" in sql
    # Additive only: no public table is created or dropped.
    assert not re.search(r"CREATE TABLE IF NOT EXISTS public\.", sql)
    assert "DROP TABLE" not in sql


REFRESH = MIGRATION.with_name("202612060002_demo_refresh_dates.sql")


def test_refresh_only_moves_dates_for_the_calling_demo_account() -> None:
    sql = REFRESH.read_text(encoding="utf-8")
    assert "SELECT data_as_of INTO v_as_of FROM demo_readonly.accounts WHERE owner_id = v_owner" in sql
    assert "ERRCODE = '42501'" in sql
    # The bypass is local to this one transaction and switched off again.
    assert "set_config('vendraloop.allow_demo_changes', 'on', TRUE)" in sql
    assert "set_config('vendraloop.allow_demo_changes', 'off', TRUE)" in sql
    # Every update is limited to the caller's own rows and never touches stock or statuses.
    updates = re.findall(r"UPDATE public\.\w+[\s\S]*?;", sql)
    assert updates and all("WHERE owner_id = v_owner" in update for update in updates)
    assert "current_stock" not in sql and "status =" not in sql
    assert "GRANT EXECUTE ON FUNCTION public.refresh_demo_data() TO authenticated" in sql
    assert "REVOKE ALL ON FUNCTION public.refresh_demo_data() FROM PUBLIC, anon" in sql
