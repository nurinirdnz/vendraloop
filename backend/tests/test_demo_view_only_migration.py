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


ADDED_DATES = MIGRATION.with_name("202612060003_demo_machine_added_dates.sql")


def test_demo_machines_are_added_before_their_first_sale_and_only_demo_rows_change() -> None:
    sql = ADDED_DATES.read_text(encoding="utf-8")
    # One day before the first sale, and never moved later than it already is.
    assert "SET created_at = first_sale.sold_at - INTERVAL '1 day'" in sql
    assert "AND m.created_at > first_sale.sold_at - INTERVAL '1 day'" in sql
    # Both the machines and the sales it reads are limited to demo accounts.
    one_time = sql.split("CREATE OR REPLACE FUNCTION", 1)[0]
    assert one_time.count("IN (SELECT owner_id FROM demo_readonly.accounts)") == 3
    # The view-only guard is off for this transaction only, then on again.
    assert "set_config('vendraloop.allow_demo_changes', 'on', TRUE)" in one_time
    assert "set_config('vendraloop.allow_demo_changes', 'off', TRUE)" in one_time
    assert "current_stock" not in sql and "status =" not in sql and "DROP " not in sql


def test_refresh_now_moves_the_added_date_with_every_other_date() -> None:
    sql = ADDED_DATES.read_text(encoding="utf-8")
    function = sql.split("CREATE OR REPLACE FUNCTION public.refresh_demo_data()", 1)[1]
    assert "SET created_at = created_at + v_shift, stock_checked_at = stock_checked_at + v_shift" in function
    updates = re.findall(r"UPDATE public\.\w+[\s\S]*?;", function)
    assert updates and all("WHERE owner_id = v_owner" in update for update in updates)
    # Same tables as the first version, nothing dropped.
    first = REFRESH.read_text(encoding="utf-8")
    assert set(re.findall(r"UPDATE public\.(\w+)", function)) == set(re.findall(r"UPDATE public\.(\w+)", first))
    assert "GRANT EXECUTE ON FUNCTION public.refresh_demo_data() TO authenticated" in function
    assert "REVOKE ALL ON FUNCTION public.refresh_demo_data() FROM PUBLIC, anon" in function


KEEP_GUESSES = MIGRATION.with_name("202612060004_demo_refresh_keeps_new_guesses.sql")


def test_refresh_moves_only_guesses_made_before_the_last_refresh() -> None:
    sql = KEEP_GUESSES.read_text(encoding="utf-8")
    function = sql.split("CREATE OR REPLACE FUNCTION public.refresh_demo_data()", 1)[1]
    guesses = re.search(r"UPDATE public\.prediction_logs[\s\S]*?;", function)
    assert guesses and "WHERE owner_id = v_owner AND created_at <= v_as_of" in guesses.group(0)
    # Everything else is the same as the previous version of the function.
    previous = ADDED_DATES.read_text(encoding="utf-8").split("CREATE OR REPLACE FUNCTION public.refresh_demo_data()", 1)[1]
    strip = lambda text: re.sub(r"\s+|--[^\n]*", "", re.sub(r"UPDATE public\.prediction_logs[\s\S]*?;", "", text))
    assert strip(function) == strip(previous)
    # One function only: no table, row or permission change beyond re-stating the grants.
    one_time = sql.split("CREATE OR REPLACE FUNCTION", 1)[0]
    assert "UPDATE" not in one_time and "DROP " not in sql and "ALTER " not in sql


FUTURE_GUESSES = MIGRATION.with_name("202612060005_demo_fix_future_guesses.sql")


def test_future_dated_demo_guesses_move_back_to_the_last_refresh_and_nothing_else_changes() -> None:
    sql = FUTURE_GUESSES.read_text(encoding="utf-8")
    code = re.sub(r"--[^\n]*", "", sql)
    updates = re.findall(r"UPDATE\s+[\w.]+", code)
    # One update, of saved guesses only, and only their date.
    assert updates == ["UPDATE public.prediction_logs"]
    assert re.search(r"SET created_at = p\.created_at - future\.shift\s+FROM", code)
    # Only demo accounts, only guesses dated after now, newest lands on the last refresh.
    assert "JOIN demo_readonly.accounts a ON a.owner_id = l.owner_id" in code
    assert code.count("created_at > NOW()") == 2
    assert "max(l.created_at) - a.data_as_of AS shift" in code
    # No schema, permission or guard change; no bypass of the view-only guard.
    for banned in ("DROP ", "ALTER ", "DELETE ", "INSERT ", "GRANT ", "REVOKE ", "CREATE ", "set_config"):
        assert banned not in code


FUTURE_DATES = MIGRATION.with_name("202612060006_demo_fix_future_dates.sql")


def test_future_dated_demo_records_move_back_by_one_amount_and_sales_times_stay() -> None:
    sql = FUTURE_DATES.read_text(encoding="utf-8")
    code = re.sub(r"--[^\n]*", "", sql)
    # Only demo accounts, and every update is limited to that account's rows.
    assert "FOR v_account IN SELECT owner_id, data_as_of FROM demo_readonly.accounts LOOP" in code
    updates = re.findall(r"UPDATE public\.\w+[\s\S]*?;", code)
    assert updates and all("WHERE owner_id = v_account.owner_id" in update for update in updates)
    # One shared amount: newest record date minus data_as_of, applied only when it is ahead.
    assert "v_shift := v_newest - v_account.data_as_of;" in code
    assert "IF v_shift > INTERVAL '0' THEN" in code
    assert "plan_date = plan_date - (created_at::DATE - (created_at - v_shift)::DATE)" in code
    assert "SET stock_checked_at = v_account.data_as_of" in code
    assert "AND stock_checked_at > v_account.data_as_of" in code
    # Sale and restock times, the added date, saved guesses and data_as_of stay as they are.
    for kept in ("sold_at", "restocked_at", "prediction_logs", "demo_readonly.accounts SET", "SET created_at = created_at - v_shift, stock"):
        assert kept not in code
    assert "UPDATE public.machines SET stock_checked_at" in code and "machines SET created_at" not in code
    # The guard is off for this transaction only, then on again; no schema, row or permission change.
    assert "set_config('vendraloop.allow_demo_changes', 'on', TRUE)" in code
    assert "set_config('vendraloop.allow_demo_changes', 'off', TRUE)" in code
    for banned in ("DROP ", "ALTER ", "DELETE ", "INSERT ", "GRANT ", "REVOKE ", "CREATE ", "current_stock", "status ="):
        assert banned not in code
