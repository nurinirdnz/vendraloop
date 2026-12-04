"""Pure-Python EVA-DTS .DEX and .CSV audit file parser for VendraLoop (VEN-19).

Parses hardware-free vending machine audit exports (.DEX EVA-DTS segments and
structured .CSV sales/slot uploads) into validated slot records, then runs
deterministic rule-based fault evaluation via ``health_rules.py``.
"""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass
from typing import Literal, Optional

from fastapi import status

from app.core.errors import AppError
from app.ops.health_rules import HealthRuleAssessment, evaluate_machine_health
from app.schemas.ops import DetectedHealthFault, DexIngestResponse, ParsedDexSlot

MAX_AUDIT_BYTES: int = 500_000
CENTS_PER_RM: float = 100.0
DEFAULT_MACHINE_CODE: str = "VM-UNKNOWN"
DEFAULT_MACHINE_NAME: str = "Uploaded Vending Machine"

# Fault codes recorded in EA2 with status/active flag 0 that are informational only
_INFO_ONLY_FAULTS: set[str] = {"DOOR_OPEN"}


@dataclass(frozen=True)
class _ParsedPayload:
    """Intermediate normalized audit payload prior to health rule evaluation."""

    machine_code: str
    machine_name: str
    file_format: Literal["dex", "csv"]
    slots: list[ParsedDexSlot]
    fault_codes: list[str]
    current_temp_c: Optional[float]
    previous_temp_c: Optional[float]
    warnings: list[str]


def _validate_payload_size(raw_content: str) -> None:
    """Ensure raw payload does not exceed the 500 KB operational safety limit."""
    if len(raw_content.encode("utf-8")) > MAX_AUDIT_BYTES:
        raise AppError(
            code="AUDIT_FILE_TOO_LARGE",
            status_code=status.HTTP_400_BAD_REQUEST,
            message="Audit file exceeds the 500 KB size limit.",
            message_ms="Saiz fail audit melebihi had maksimum 500 KB.",
        )


def _detect_format(filename: str, raw_content: str) -> Literal["dex", "csv"]:
    """Detect whether the uploaded payload is an EVA-DTS .DEX or .CSV file."""
    lower_name = filename.strip().lower()
    if lower_name.endswith(".dex"):
        return "dex"
    if lower_name.endswith(".csv"):
        return "csv"

    first_line = next(
        (line.strip() for line in raw_content.splitlines() if line.strip()),
        "",
    )
    if "*" in first_line and first_line.split("*", 1)[0].upper() in {
        "DXS",
        "ST",
        "ID1",
        "PA1",
        "EA1",
        "EA2",
        "MA5",
    }:
        return "dex"
    if "," in first_line:
        return "csv"

    raise AppError(
        code="UNSUPPORTED_AUDIT_FORMAT",
        status_code=status.HTTP_400_BAD_REQUEST,
        message="Unsupported audit file format. Please upload a .DEX or .CSV file.",
        message_ms="Format fail audit tidak disokong. Sila muat naik fail .DEX atau .CSV.",
    )


def _safe_float(value: str | None) -> Optional[float]:
    """Safely parse a string into a finite float, returning None when invalid."""
    if value is None:
        return None
    cleaned = value.strip().replace("°C", "").replace("C", "")
    if not cleaned:
        return None
    try:
        parsed = float(cleaned)
    except ValueError:
        return None
    if parsed != parsed or parsed in (float("inf"), float("-inf")):
        return None
    return parsed


def _safe_int(value: str | None) -> Optional[int]:
    """Safely parse a string into a non-negative integer, returning None when invalid."""
    parsed_float = _safe_float(value)
    if parsed_float is None or parsed_float < 0:
        return None
    return int(round(parsed_float))


def _parse_dex_content(raw_content: str, machine_id_override: Optional[str]) -> _ParsedPayload:
    """Parse EVA-DTS .DEX segments (ID1, PA1/PA2, EA1/EA2, MA5) into structured records."""
    lines = [line.strip() for line in raw_content.splitlines() if line.strip()]
    if not lines:
        raise AppError(
            code="EMPTY_DEX_FILE",
            status_code=status.HTTP_400_BAD_REQUEST,
            message="The uploaded .DEX file is empty.",
            message_ms="Fail .DEX yang dimuat naik adalah kosong.",
        )

    machine_code = machine_id_override.strip() if machine_id_override else DEFAULT_MACHINE_CODE
    machine_name = DEFAULT_MACHINE_NAME
    slots_by_selection: dict[str, dict[str, object]] = {}
    slot_order: list[str] = []
    active_selection: Optional[str] = None
    ea1_counts: dict[str, int] = {}
    fault_codes: list[str] = []
    current_temp_c: Optional[float] = None
    previous_temp_c: Optional[float] = None
    warnings: list[str] = []

    for line_no, line in enumerate(lines, start=1):
        parts = [part.strip() for part in line.split("*")]
        segment = parts[0].upper()

        if segment == "ID1":
            # Format: ID1*<machine_code>*<model>*<serial>*<location_name>**<asset_tag>
            if len(parts) > 1 and parts[1] and not machine_id_override:
                machine_code = parts[1]
            if len(parts) > 4 and parts[4]:
                machine_name = parts[4]
            elif len(parts) > 2 and parts[2] and machine_name == DEFAULT_MACHINE_NAME:
                machine_name = parts[2]

        elif segment == "PA1":
            # Format: PA1*<selection_code>*<price_cents>*<sku_code>*<capacity>...
            if len(parts) < 2 or not parts[1]:
                warnings.append(f"Line {line_no}: skipped PA1 segment with missing selection code.")
                continue
            selection_code = parts[1].upper()
            price_cents = _safe_float(parts[2]) if len(parts) > 2 else None
            if price_cents is None or price_cents < 0:
                warnings.append(f"Line {line_no}: invalid price in PA1 for slot {selection_code}; defaulted to RM 0.00.")
                price_rm = 0.0
            else:
                price_rm = round(price_cents / CENTS_PER_RM, 2)

            sku_code = parts[3].upper() if len(parts) > 3 and parts[3] else f"SKU-{selection_code}"
            if selection_code not in slots_by_selection:
                slots_by_selection[selection_code] = {
                    "selection_code": selection_code,
                    "sku_code": sku_code,
                    "price_rm": price_rm,
                    "vends_since_reset": 0,
                    "estimated_stock": None,
                }
                slot_order.append(selection_code)
            else:
                slots_by_selection[selection_code]["sku_code"] = sku_code
                slots_by_selection[selection_code]["price_rm"] = price_rm
            active_selection = selection_code

        elif segment == "PA2":
            # Format: PA2*<vends_since_reset>*<value_cents>*<estimated_stock>*<stock_value_cents>
            if active_selection is None or active_selection not in slots_by_selection:
                warnings.append(f"Line {line_no}: PA2 segment appeared before any PA1 slot definition.")
                continue
            vends = _safe_int(parts[1]) if len(parts) > 1 else None
            if vends is not None:
                slots_by_selection[active_selection]["vends_since_reset"] = vends
            if len(parts) > 3:
                stock = _safe_int(parts[3])
                if stock is not None:
                    slots_by_selection[active_selection]["estimated_stock"] = stock

        elif segment == "EA1":
            # Format: EA1*<event_group_id>*<YYYYMMDD>*<HHMMSS>*<count>
            if len(parts) > 1 and parts[1]:
                event_key = parts[1].upper()
                count_val = _safe_int(parts[4]) if len(parts) > 4 else None
                ea1_counts[event_key] = max(1, count_val or 1)

        elif segment == "EA2":
            # Format: EA2*<event_group_id>*<seq>*<duration>*<FAULT_CODE>*<active_flag>
            if len(parts) > 4 and parts[4]:
                event_key = parts[1].upper() if len(parts) > 1 else ""
                fault_code = parts[4].upper()
                active_flag = _safe_int(parts[5]) if len(parts) > 5 else 1
                if fault_code in _INFO_ONLY_FAULTS and active_flag == 0:
                    warnings.append(f"Line {line_no}: historical cleared event {fault_code} noted.")
                    continue
                repeat_count = min(ea1_counts.get(event_key, 1), 10)
                fault_codes.extend([fault_code] * repeat_count)
            elif len(parts) > 1 and parts[1]:
                fault_codes.append(parts[1].upper())

        elif segment == "MA5":
            # Optional telemetry temperature line: MA5*TEMP*<prev_c>*<curr_c> or MA5*TEMP*<curr_c>
            tag = parts[1].upper() if len(parts) > 1 else ""
            if tag in {"TEMP", "FRIDGE_TEMP", "COOLING_TEMP"}:
                if len(parts) >= 4:
                    prev_val = _safe_float(parts[2])
                    curr_val = _safe_float(parts[3])
                    if prev_val is not None:
                        previous_temp_c = prev_val
                    if curr_val is not None:
                        current_temp_c = curr_val
                elif len(parts) == 3:
                    curr_val = _safe_float(parts[2])
                    if curr_val is not None:
                        current_temp_c = curr_val

    parsed_slots = [
        ParsedDexSlot(
            selection_code=str(slots_by_selection[code]["selection_code"]),
            sku_code=str(slots_by_selection[code]["sku_code"]),
            price_rm=float(slots_by_selection[code]["price_rm"]),
            vends_since_reset=int(slots_by_selection[code]["vends_since_reset"]),
            estimated_stock=(
                int(slots_by_selection[code]["estimated_stock"])
                if slots_by_selection[code]["estimated_stock"] is not None
                else None
            ),
        )
        for code in slot_order
    ]

    if not parsed_slots and not fault_codes and current_temp_c is None:
        raise AppError(
            code="UNRECOGNIZED_DEX_PAYLOAD",
            status_code=status.HTTP_400_BAD_REQUEST,
            message="We could not read any products or machine alerts from this file. Please check it is the right machine file and try again.",
            message_ms="Kami tidak dapat membaca sebarang produk atau amaran mesin daripada fail ini. Sila pastikan ia fail mesin yang betul dan cuba lagi.",
        )

    return _ParsedPayload(
        machine_code=machine_code,
        machine_name=machine_name,
        file_format="dex",
        slots=parsed_slots,
        fault_codes=fault_codes,
        current_temp_c=current_temp_c,
        previous_temp_c=previous_temp_c,
        warnings=warnings,
    )


def _parse_csv_content(raw_content: str, machine_id_override: Optional[str]) -> _ParsedPayload:
    """Parse structured vending sales or slot audit .CSV rows into slot records."""
    reader = csv.DictReader(io.StringIO(raw_content.strip()))
    if not reader.fieldnames:
        raise AppError(
            code="EMPTY_CSV_FILE",
            status_code=status.HTTP_400_BAD_REQUEST,
            message="This spreadsheet file is empty or missing column titles at the top. Please check the file and try again.",
            message_ms="Fail jadual ini kosong atau tiada tajuk lajur di bahagian atas. Sila semak fail tersebut dan cuba lagi.",
        )

    headers = {h.strip().lower(): h for h in reader.fieldnames if h and h.strip()}
    has_sku = any(k in headers for k in ("sku_code", "sku", "product_code"))
    if not has_sku:
        raise AppError(
            code="INVALID_CSV_COLUMNS",
            status_code=status.HTTP_400_BAD_REQUEST,
            message="This spreadsheet needs a product code column (such as 'sku_code' or 'sku'). Please add it and try again.",
            message_ms="Fail jadual ini memerlukan lajur kod produk (seperti 'sku_code' atau 'sku'). Sila tambah lajur tersebut dan cuba lagi.",
        )

    def _get(row: dict[str, str], *aliases: str) -> str:
        for alias in aliases:
            orig_key = headers.get(alias)
            if orig_key and row.get(orig_key) is not None:
                return row[orig_key].strip()
        return ""

    machine_code = machine_id_override.strip() if machine_id_override else DEFAULT_MACHINE_CODE
    machine_name = DEFAULT_MACHINE_NAME
    aggregated: dict[str, dict[str, object]] = {}
    slot_keys_order: list[str] = []
    fault_codes: list[str] = []
    current_temp_c: Optional[float] = None
    previous_temp_c: Optional[float] = None
    warnings: list[str] = []

    for row_idx, row in enumerate(reader, start=2):
        row_machine = _get(row, "machine_id", "machine_code")
        if row_machine and not machine_id_override and machine_code == DEFAULT_MACHINE_CODE:
            machine_code = row_machine

        row_name = _get(row, "machine_name", "location")
        if row_name and machine_name == DEFAULT_MACHINE_NAME:
            machine_name = row_name

        sku_code = _get(row, "sku_code", "sku", "product_code").upper()
        if not sku_code:
            warnings.append(f"Row {row_idx}: skipped row with missing sku_code.")
            continue

        explicit_slot = _get(row, "selection_code", "slot", "selection").upper()
        units_sold = _safe_int(_get(row, "vends_since_reset", "units_sold", "vends"))
        revenue_rm = _safe_float(_get(row, "revenue_rm", "total_rm"))
        explicit_price = _safe_float(_get(row, "price_rm", "price", "unit_price_rm"))
        stock_val = _safe_int(_get(row, "estimated_stock", "stock", "current_stock"))

        if explicit_price is not None and explicit_price >= 0:
            unit_price = round(explicit_price, 2)
        elif revenue_rm is not None and units_sold and units_sold > 0:
            unit_price = round(revenue_rm / units_sold, 2)
        else:
            unit_price = 0.0

        agg_key = explicit_slot if explicit_slot else sku_code
        if agg_key not in aggregated:
            assigned_slot = explicit_slot if explicit_slot else f"CSV-{len(slot_keys_order) + 1:02d}"
            aggregated[agg_key] = {
                "selection_code": assigned_slot,
                "sku_code": sku_code,
                "price_rm": unit_price,
                "vends_since_reset": units_sold or 0,
                "estimated_stock": stock_val,
            }
            slot_keys_order.append(agg_key)
        else:
            aggregated[agg_key]["vends_since_reset"] = int(aggregated[agg_key]["vends_since_reset"]) + (
                units_sold or 0
            )
            if unit_price > 0:
                aggregated[agg_key]["price_rm"] = unit_price
            if stock_val is not None:
                aggregated[agg_key]["estimated_stock"] = stock_val

        row_fault = _get(row, "fault_code", "event_code", "error_code").upper()
        if row_fault:
            fault_codes.append(row_fault)

        row_curr_temp = _safe_float(_get(row, "current_temp_c", "temp_c"))
        if row_curr_temp is not None:
            current_temp_c = row_curr_temp

        row_prev_temp = _safe_float(_get(row, "previous_temp_c", "prev_temp_c"))
        if row_prev_temp is not None:
            previous_temp_c = row_prev_temp

    if not slot_keys_order:
        raise AppError(
            code="NO_VALID_CSV_ROWS",
            status_code=status.HTTP_400_BAD_REQUEST,
            message="We could not read any products from this file. Please check it is the right file and try again.",
            message_ms="Kami tidak dapat membaca sebarang produk daripada fail ini. Sila pastikan ia fail yang betul dan cuba lagi.",
        )

    if machine_name == DEFAULT_MACHINE_NAME and machine_code != DEFAULT_MACHINE_CODE:
        machine_name = f"Machine {machine_code}"

    parsed_slots = [
        ParsedDexSlot(
            selection_code=str(aggregated[key]["selection_code"]),
            sku_code=str(aggregated[key]["sku_code"]),
            price_rm=float(aggregated[key]["price_rm"]),
            vends_since_reset=int(aggregated[key]["vends_since_reset"]),
            estimated_stock=(
                int(aggregated[key]["estimated_stock"])
                if aggregated[key]["estimated_stock"] is not None
                else None
            ),
        )
        for key in slot_keys_order
    ]

    return _ParsedPayload(
        machine_code=machine_code,
        machine_name=machine_name,
        file_format="csv",
        slots=parsed_slots,
        fault_codes=fault_codes,
        current_temp_c=current_temp_c,
        previous_temp_c=previous_temp_c,
        warnings=warnings,
    )


def _assessment_to_faults(assessment: HealthRuleAssessment) -> list[DetectedHealthFault]:
    """Map a deterministic HealthRuleAssessment into structured API fault alerts."""
    if assessment.severity == "healthy" or not assessment.triggered_rules:
        return []

    mapped_severity: Literal["watch", "warning", "critical"] = (
        "watch" if assessment.severity == "healthy" else assessment.severity
    )
    return [
        DetectedHealthFault(
            event_code=assessment.triggered_rules[0],
            severity=mapped_severity,
            summary_en=assessment.explanation_en,
            summary_ms=assessment.explanation_ms,
            recommended_spare_part=assessment.recommended_spare_part,
            estimated_repair_risk_rm=assessment.health_downtime_risk_rm,
        )
    ]


def parse_audit_payload(
    *,
    filename: str,
    raw_content: str,
    machine_id: Optional[str] = None,
    persisted: bool = False,
) -> DexIngestResponse:
    """Parse an EVA-DTS .DEX or .CSV payload and run rule-based health checks.

    Args:
        filename: Original uploaded filename (used for .dex / .csv detection).
        raw_content: Raw UTF-8 text content of the audit export (<= 500 KB).
        machine_id: Optional explicit machine identifier overriding embedded ID1 code.
        persisted: Whether the parsed audit payload was saved to Supabase.

    Returns:
        DexIngestResponse with parsed slots, rule-based faults, and reconciliation warnings.
    """
    _validate_payload_size(raw_content)
    file_format = _detect_format(filename, raw_content)
    parsed = (
        _parse_dex_content(raw_content, machine_id)
        if file_format == "dex"
        else _parse_csv_content(raw_content, machine_id)
    )

    health_assessment = evaluate_machine_health(
        fault_codes=parsed.fault_codes,
        current_temp_c=parsed.current_temp_c,
        previous_temp_c=parsed.previous_temp_c,
        machine_label=parsed.machine_name,
    )
    detected_faults = _assessment_to_faults(health_assessment)

    return DexIngestResponse(
        machine_code=parsed.machine_code,
        machine_name=parsed.machine_name,
        file_format=parsed.file_format,
        parsed_slots=parsed.slots,
        detected_faults=detected_faults,
        warnings=parsed.warnings,
        persisted=persisted,
    )
