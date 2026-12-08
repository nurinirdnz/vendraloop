"""Checks the 8 Dec 2026 security hardening migration (text-level, like the other migration tests)."""

import re
from pathlib import Path

MIGRATION = (
    Path(__file__).resolve().parents[2] / "supabase" / "migrations" / "202612080001_security_hardening.sql"
)

# Policies that must now also check the linked machine, slot, plan or problem.
STRICTER_POLICIES = {
    "slots_owner_all": "public.slots",
    "sales_logs_owner_all": "public.sales_logs",
    "restock_logs_owner_all": "public.restock_logs",
    "health_issues_owner_all": "public.health_issues",
    "dex_uploads_owner_all": "public.dex_uploads",
    "approvals_owner_all": "public.approvals",
    "customer_reports_owner_update": "public.customer_reports",
}


def _sql() -> str:
    return MIGRATION.read_text(encoding="utf-8")


def _policy_block(sql: str, name: str) -> str:
    """Return the text of one ALTER POLICY statement."""
    start = sql.index(f'ALTER POLICY "{name}"')
    return sql[start : sql.index(";", start)]


def test_demo_sign_in_details_are_locked_with_a_team_escape_hatch() -> None:
    sql = _sql()
    assert "BEFORE UPDATE ON auth.users" in sql
    assert "SECURITY DEFINER" in sql and "SET search_path TO ''" in sql
    for column in ("encrypted_password", "email", "phone", "email_change", "phone_change"):
        assert f"NEW.{column}" in sql
    assert "RAISE EXCEPTION 'DEMO_ACCOUNT_LOCKED' USING ERRCODE = '42501'" in sql
    assert "current_setting('vendraloop.allow_demo_credentials', TRUE) = 'on'" in sql
    assert "FROM PUBLIC, anon, authenticated" in sql


def test_each_policy_checks_the_linked_record_belongs_to_the_owner() -> None:
    sql = _sql()
    for name, table in STRICTER_POLICIES.items():
        block = _policy_block(sql, name)
        assert f"ON {table}" in block
        assert "WITH CHECK" in block and "USING" not in block  # reading rules stay the same
        assert "auth.uid()" in block and "EXISTS" in block


def test_outer_columns_are_table_qualified_so_checks_are_not_always_true() -> None:
    """An unqualified column inside the sub-select would compare a row with itself."""
    sql = _sql()
    for name, table in STRICTER_POLICIES.items():
        block = _policy_block(sql, name)
        short = table.split(".")[1]
        for subquery in re.findall(r"EXISTS \((.*?)\)", block, flags=re.S):
            where = subquery.split("WHERE", 1)[1]
            references = re.findall(r"= (\w+)\.(\w+)_id", where)
            assert references, f"{name} sub-select has no outer reference"
            assert all(alias == short for alias, _ in references), f"{name}: {where}"


def test_logs_check_the_slot_is_on_the_same_machine() -> None:
    sql = _sql()
    for name in ("sales_logs_owner_all", "restock_logs_owner_all"):
        table = name.removesuffix("_owner_all")
        assert f"s.machine_id = {table}.machine_id" in _policy_block(sql, name)


def test_set_updated_at_gets_a_fixed_search_path() -> None:
    assert "ALTER FUNCTION public.set_updated_at() SET search_path = '';" in _sql()
