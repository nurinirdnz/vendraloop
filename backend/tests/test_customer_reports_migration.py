"""Checks for the customer QR report migration (12th table).

Like the other migration checks, these read the SQL file directly, so they run
without a database. The behaviour itself (link checks, hourly limit, consent,
owner isolation) was exercised against PostgreSQL when the migration was written.
"""

import re
from pathlib import Path

CUSTOMER_REPORTS_SQL = (
    Path(__file__).resolve().parents[2] / "supabase" / "migrations" / "202612050005_customer_reports.sql"
)


def _sql() -> str:
    """Return the migration's SQL."""
    return CUSTOMER_REPORTS_SQL.read_text(encoding="utf-8")


def test_customers_can_only_call_the_two_public_functions() -> None:
    """Signed-out visitors may look up the machine and send a report, nothing else."""
    sql = _sql()
    anon_grants = re.findall(r"GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\)\s+TO anon", sql)

    assert sorted(anon_grants) == ["get_report_machine", "submit_customer_report"]
    assert "REVOKE ALL ON public.customer_reports FROM PUBLIC, anon, authenticated;" in sql
    assert not re.search(r"GRANT [^;]* ON public\.customer_reports TO anon", sql)


def test_reports_are_added_only_through_the_checked_function() -> None:
    """No INSERT or DELETE policy or grant for owners; they may change only the status and link."""
    sql = _sql()
    policies = re.findall(r"CREATE POLICY[^;]*ON public\.customer_reports[^;]*;", sql, flags=re.DOTALL)

    assert len(policies) == 2
    assert all("auth.uid() = owner_id" in policy for policy in policies)
    assert not any("FOR INSERT" in policy or "FOR DELETE" in policy for policy in policies)
    assert "GRANT UPDATE (status, health_issue_id) ON public.customer_reports TO authenticated;" in sql


def test_public_functions_check_the_link_limit_and_consent() -> None:
    """The submit function refuses bad links, too many reports and a phone without consent."""
    sql = _sql()

    for code in ("REPORT_LINK_INVALID", "TOO_MANY_REPORTS", "PHONE_NEEDS_CONSENT", "BAD_PHONE"):
        assert f"RAISE EXCEPTION '{code}'" in sql, code
    assert "c_max_reports_per_hour CONSTANT INTEGER := 10;" in sql
    # Security-definer functions must not trust the caller's search path.
    definers = re.findall(r"^SECURITY DEFINER$", sql, flags=re.MULTILINE)
    safe_definers = re.findall(r"^SECURITY DEFINER\r?\nSET search_path = ''$", sql, flags=re.MULTILINE)
    assert len(definers) == 2
    assert len(safe_definers) == len(definers)


def test_marking_a_report_done_wipes_the_phone_number() -> None:
    """Personal data is kept no longer than needed."""
    sql = _sql()

    assert "NEW.phone := NULL;" in sql
    assert "CONSTRAINT customer_reports_phone_needs_consent CHECK (phone IS NULL OR phone_consent)" in sql
