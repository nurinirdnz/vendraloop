"""Checks for "when was the stock last checked" (team feedback #8).

The migration is read as text (no database needed), and the audit file sync is
run against a small fake HTTP client that records every request.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from pathlib import Path

from app.core.config import Settings
from app.db.ops_repo import OpsRepository
from app.schemas.ops import DexIngestResponse, ParsedDexSlot

MIGRATION_SQL = (
    Path(__file__).resolve().parents[2]
    / "supabase"
    / "migrations"
    / "202612050003_machine_stock_checked_at.sql"
)

MACHINE_ID = "11111111-1111-1111-1111-111111111111"
OWNER_ID = "22222222-2222-2222-2222-222222222222"


def test_migration_adds_a_never_empty_check_time_to_machines() -> None:
    """Old machines are filled in first, then the column is required with a NOW() default."""
    sql = MIGRATION_SQL.read_text(encoding="utf-8")

    assert "ADD COLUMN IF NOT EXISTS stock_checked_at TIMESTAMPTZ" in sql
    backfill = sql.index("UPDATE public.machines")
    not_null = sql.index("SET NOT NULL")
    assert backfill < not_null
    assert "GREATEST(" in sql and "MAX(s.updated_at)" in sql
    assert "ALTER COLUMN stock_checked_at SET DEFAULT NOW()" in sql
    # The column lives on machines, so its existing owner-only RLS covers it.
    assert "CREATE TABLE" not in sql
    assert "DISABLE ROW LEVEL SECURITY" not in sql


@dataclass
class _Response:
    status_code: int
    body: object = None

    def json(self) -> object:
        return self.body


@dataclass
class _FakeClient:
    """Answers the slot lookup and records every PATCH as (url, json)."""

    slots: list[dict[str, object]]
    slot_patch_status: int = 204
    patches: list[tuple[str, dict[str, object]]] = field(default_factory=list)

    async def get(self, url: str, headers: dict[str, str]) -> _Response:
        return _Response(200, self.slots)

    async def patch(self, url: str, headers: dict[str, str], json: dict[str, object]) -> _Response:
        self.patches.append((url, json))
        if "/rest/v1/slots" in url:
            return _Response(self.slot_patch_status)
        return _Response(204)


def _ingest(*stocks: int | None) -> DexIngestResponse:
    return DexIngestResponse(
        machine_code="VM-01",
        machine_name="UiTM Library",
        file_format="dex",
        parsed_slots=[
            ParsedDexSlot(
                selection_code=f"A{index + 1}",
                sku_code=f"SKU-{index + 1}",
                price_rm=3.0,
                vends_since_reset=5,
                estimated_stock=stock,
            )
            for index, stock in enumerate(stocks)
        ],
        detected_faults=[],
    )


def _sync(client: _FakeClient, ingest: DexIngestResponse) -> None:
    repo = OpsRepository(settings=Settings(supabase_url="https://example.supabase.co"))
    asyncio.run(
        repo._sync_machine_slots(  # noqa: SLF001 - testing the private sync step directly
            client=client,  # type: ignore[arg-type]
            base_url="https://example.supabase.co",
            owner_id=OWNER_ID,
            machine_id=MACHINE_ID,
            ingest_result=ingest,
        )
    )


def test_audit_file_counts_as_a_stock_check() -> None:
    """After the slot counts are saved, the machine's check time is set for that owner only."""
    client = _FakeClient(slots=[{"id": "slot-1", "selection_code": "A1", "capacity": 10}])

    _sync(client, _ingest(7))

    assert client.patches[0] == (
        f"https://example.supabase.co/rest/v1/slots?id=eq.slot-1&owner_id=eq.{OWNER_ID}",
        {"current_stock": 7},
    )
    machine_url, machine_json = client.patches[1]
    assert machine_url == (
        f"https://example.supabase.co/rest/v1/machines?id=eq.{MACHINE_ID}&owner_id=eq.{OWNER_ID}"
    )
    assert set(machine_json) == {"stock_checked_at"}


def test_no_check_time_when_no_stock_number_was_saved() -> None:
    """A file with no stock numbers, unknown slots, or failed saves leaves the time alone."""
    no_numbers = _FakeClient(slots=[{"id": "slot-1", "selection_code": "A1", "capacity": 10}])
    _sync(no_numbers, _ingest(None))
    assert no_numbers.patches == []

    unknown_slot = _FakeClient(slots=[{"id": "slot-9", "selection_code": "B9", "capacity": 10}])
    _sync(unknown_slot, _ingest(4))
    assert unknown_slot.patches == []

    failed = _FakeClient(
        slots=[{"id": "slot-1", "selection_code": "A1", "capacity": 10}],
        slot_patch_status=500,
    )
    _sync(failed, _ingest(4))
    assert [url for url, _ in failed.patches if "/machines" in url] == []
