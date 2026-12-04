"""Checks for the `owner_settings` migration (Restock budget, 11th table).

These read the SQL files directly, like the VEN-35 RLS checks in `test_ops.py`,
so they run without a database.
"""

import re
from pathlib import Path

MIGRATIONS_DIR = Path(__file__).resolve().parents[2] / "supabase" / "migrations"
OWNER_SETTINGS_SQL = MIGRATIONS_DIR / "202612050001_owner_settings.sql"


def _read_all_migrations() -> str:
    """Return every migration file's SQL, joined in run order."""
    return "\n".join(path.read_text(encoding="utf-8") for path in sorted(MIGRATIONS_DIR.glob("*.sql")))


def test_every_table_in_every_migration_has_row_level_security() -> None:
    """A table without RLS would be readable by any signed-in owner, so none may be missed."""
    all_sql = _read_all_migrations()
    tables = re.findall(r"CREATE TABLE IF NOT EXISTS public\.(\w+)", all_sql)

    assert "owner_settings" in tables
    assert len(tables) == 11
    for table in tables:
        assert f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY;" in all_sql, table


def test_owner_settings_only_lets_owners_read_and_save_their_own_row() -> None:
    """Select, insert and update are owner-only; there is no delete policy or grant."""
    sql = OWNER_SETTINGS_SQL.read_text(encoding="utf-8")
    policies = re.findall(
        r'CREATE POLICY\s+"[^"]+"\s+ON\s+public\.owner_settings[^;]*;',
        sql,
        flags=re.IGNORECASE | re.DOTALL,
    )

    assert len(policies) == 3
    for kind in ("FOR SELECT", "FOR INSERT", "FOR UPDATE"):
        matching = [policy for policy in policies if kind in policy]
        assert len(matching) == 1, kind
        assert "auth.uid() = owner_id" in matching[0]
    update_policy = next(policy for policy in policies if "FOR UPDATE" in policy)
    assert "USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id)" in update_policy
    assert "FOR DELETE" not in sql
    assert "FOR ALL" not in sql
    assert "GRANT SELECT, INSERT, UPDATE ON public.owner_settings TO authenticated;" in sql


def test_owner_settings_budget_is_one_row_per_owner_and_never_negative() -> None:
    """The owner id is the key (one row each) and the database refuses a negative budget."""
    sql = OWNER_SETTINGS_SQL.read_text(encoding="utf-8")

    assert "owner_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE" in sql
    assert "restock_budget_rm NUMERIC(10, 2)" in sql
    assert "CHECK (restock_budget_rm IS NULL OR restock_budget_rm >= 0)" in sql
    assert "EXECUTE FUNCTION public.set_updated_at()" in sql
