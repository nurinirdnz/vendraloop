"""Deterministic rule-based machine health scorer and spare-part mapper.

Explicitly rule-based (not machine learning) per VendraLoop Engineering
Standards §10. Maps telemetry temperature drift and EVA-DTS .DEX fault codes
to severity levels, emergency repair risk in Malaysian Ringgit (RM), spare-part
checklists, and bilingual (EN / MS) plain-language explanations for operators.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal, Sequence

SeverityLevel = Literal["healthy", "watch", "warning", "critical"]

# Explicit business rule thresholds (transparent, deterministic rules — not ML)
COOLING_WARNING_TEMP_C: float = 6.5
COOLING_CRITICAL_TEMP_C: float = 8.0
COOLING_MIN_DRIFT_DELTA_C: float = 2.0
COIL_JAM_REPEAT_THRESHOLD: int = 2

# Deterministic emergency repair risk estimates (RM)
RISK_COOLING_EMERGENCY_RM: float = 280.0
RISK_PAYMENT_MODULE_EMERGENCY_RM: float = 120.0
RISK_COIL_JAM_EMERGENCY_RM: float = 85.0
RISK_UNKNOWN_FAULT_WATCH_RM: float = 50.0

_SEVERITY_RANK: dict[SeverityLevel, int] = {
    "healthy": 0,
    "watch": 1,
    "warning": 2,
    "critical": 3,
}


@dataclass(frozen=True)
class HealthRuleAssessment:
    """Deterministic rule-based machine health evaluation output."""

    is_rule_based: bool = True
    severity: SeverityLevel = "healthy"
    health_downtime_risk_rm: float = 0.0
    recommended_spare_part: str | None = None
    spare_parts: list[str] = field(default_factory=list)
    triggered_rules: list[str] = field(default_factory=list)
    explanation_en: str = "Machine telemetry and fault logs are within normal operating limits."
    explanation_ms: str = "Telemetri mesin dan log ralat berada dalam julat operasi normal."


def _max_severity(current: SeverityLevel, candidate: SeverityLevel) -> SeverityLevel:
    return candidate if _SEVERITY_RANK[candidate] > _SEVERITY_RANK[current] else current


def _normalise_fault_codes(fault_codes: Sequence[str] | None) -> list[str]:
    if not fault_codes:
        return []
    return [code.strip().upper() for code in fault_codes if code and code.strip()]


def evaluate_machine_health(
    *,
    fault_codes: Sequence[str] | None = None,
    current_temp_c: float | None = None,
    previous_temp_c: float | None = None,
    machine_label: str | None = None,
) -> HealthRuleAssessment:
    """Evaluate machine breakdown risk using explicit deterministic business rules.

    Note: This is a transparent rule-based evaluator (zero ML/AI inference).

    Args:
        fault_codes: List of .DEX or telemetry fault codes (duplicates represent repeat counts).
        current_temp_c: Latest internal fridge temperature in Celsius.
        previous_temp_c: Earlier baseline fridge temperature in Celsius (for drift detection).
        machine_label: Optional machine display name (e.g., "Hospital Shah Alam #08").

    Returns:
        HealthRuleAssessment with severity, RM repair risk, spare parts, and EN/BM explanations.
    """
    normalised_codes = _normalise_fault_codes(fault_codes)
    severity: SeverityLevel = "healthy"
    total_risk_rm: float = 0.0
    spare_parts: list[str] = []
    triggered_rules: list[str] = []
    en_notes: list[str] = []
    ms_notes: list[str] = []
    handled_codes: set[str] = set()

    prefix_en = f"[{machine_label}] " if machine_label else ""
    prefix_ms = f"[{machine_label}] " if machine_label else ""

    # 1. Cooling / Compressor Drift Rule
    has_compressor_fault = any(
        code in {"COMPRESSOR_TEMP_DRIFT", "COOLING_DRIFT", "TEMP_DRIFT"}
        for code in normalised_codes
    )
    for code in normalised_codes:
        if code in {"COMPRESSOR_TEMP_DRIFT", "COOLING_DRIFT", "TEMP_DRIFT"}:
            handled_codes.add(code)

    temp_drift_delta = (
        round(current_temp_c - previous_temp_c, 2)
        if (current_temp_c is not None and previous_temp_c is not None)
        else None
    )

    is_critical_temp = current_temp_c is not None and current_temp_c >= COOLING_CRITICAL_TEMP_C
    is_warning_temp = current_temp_c is not None and current_temp_c >= COOLING_WARNING_TEMP_C
    is_drift_temp = (
        temp_drift_delta is not None
        and temp_drift_delta >= COOLING_MIN_DRIFT_DELTA_C
        and (current_temp_c is not None and current_temp_c > 5.0)
    )

    if is_critical_temp or is_warning_temp or is_drift_temp or has_compressor_fault:
        cooling_severity: SeverityLevel = "critical" if is_critical_temp else "warning"
        severity = _max_severity(severity, cooling_severity)
        total_risk_rm += RISK_COOLING_EMERGENCY_RM
        spare_parts.append("1x RELAY-C12")
        triggered_rules.append("RULE_COOLING_DRIFT")

        if previous_temp_c is not None and current_temp_c is not None:
            en_notes.append(
                f"{prefix_en}Rule-based alert: Fridge temperature drifted from "
                f"{previous_temp_c:.1f}°C to {current_temp_c:.1f}°C (threshold ≥ {COOLING_WARNING_TEMP_C:.1f}°C). "
                f"Carry 1x RELAY-C12 during next refill to prevent a RM {RISK_COOLING_EMERGENCY_RM:.0f} emergency compressor callout."
            )
            ms_notes.append(
                f"{prefix_ms}Amaran berasaskan peraturan: Suhu peti sejuk meningkat daripada "
                f"{previous_temp_c:.1f}°C ke {current_temp_c:.1f}°C (had ≥ {COOLING_WARNING_TEMP_C:.1f}°C). "
                f"Bawa 1x RELAY-C12 semasa pengisian semula untuk mengelakkan kos baik pulih kecemasan RM {RISK_COOLING_EMERGENCY_RM:.0f}."
            )
        elif current_temp_c is not None:
            en_notes.append(
                f"{prefix_en}Rule-based alert: Fridge temperature reached {current_temp_c:.1f}°C "
                f"(threshold ≥ {COOLING_WARNING_TEMP_C:.1f}°C). Bring 1x RELAY-C12 to avoid a RM {RISK_COOLING_EMERGENCY_RM:.0f} compressor breakdown."
            )
            ms_notes.append(
                f"{prefix_ms}Amaran berasaskan peraturan: Suhu peti sejuk mencecah {current_temp_c:.1f}°C "
                f"(had ≥ {COOLING_WARNING_TEMP_C:.1f}°C). Bawa 1x RELAY-C12 untuk mengelakkan kerosakan pemampat RM {RISK_COOLING_EMERGENCY_RM:.0f}."
            )
        else:
            en_notes.append(
                f"{prefix_en}Rule-based alert: Compressor temperature drift fault detected (COMPRESSOR_TEMP_DRIFT). "
                f"Inspect relay and pack 1x RELAY-C12 to avoid a RM {RISK_COOLING_EMERGENCY_RM:.0f} emergency repair."
            )
            ms_notes.append(
                f"{prefix_ms}Amaran berasaskan peraturan: Ralat hanyutan suhu pemampat dikesan (COMPRESSOR_TEMP_DRIFT). "
                f"Periksa geganti dan bawa 1x RELAY-C12 untuk mengelakkan pembaikan kecemasan RM {RISK_COOLING_EMERGENCY_RM:.0f}."
            )

    # 2. Repeated Coil Jam Rule (COIL_101_VEND_JAM count >= 2, or single watch)
    coil_jam_codes = [
        code for code in normalised_codes if "COIL" in code and "JAM" in code
    ]
    for code in coil_jam_codes:
        handled_codes.add(code)

    if coil_jam_codes:
        jam_count = len(coil_jam_codes)
        if jam_count >= COIL_JAM_REPEAT_THRESHOLD:
            severity = _max_severity(severity, "warning")
            total_risk_rm += RISK_COIL_JAM_EMERGENCY_RM
            spare_parts.append("1x COIL-MOTOR-101")
            triggered_rules.append("RULE_REPEATED_COIL_JAM")
            en_notes.append(
                f"{prefix_en}Rule-based alert: Coil vend jam occurred {jam_count} times (threshold ≥ {COIL_JAM_REPEAT_THRESHOLD}). "
                f"Pack 1x COIL-MOTOR-101 to prevent a RM {RISK_COIL_JAM_EMERGENCY_RM:.0f} emergency service visit."
            )
            ms_notes.append(
                f"{prefix_ms}Amaran berasaskan peraturan: Gegelung produk tersangkut sebanyak {jam_count} kali (had ≥ {COIL_JAM_REPEAT_THRESHOLD}). "
                f"Bawa 1x COIL-MOTOR-101 untuk mengelakkan panggilan servis kecemasan RM {RISK_COIL_JAM_EMERGENCY_RM:.0f}."
            )
        else:
            severity = _max_severity(severity, "watch")
            triggered_rules.append("RULE_SINGLE_COIL_JAM_WATCH")
            en_notes.append(
                f"{prefix_en}Rule-based watch: Single coil vend jam logged ({coil_jam_codes[0]}). "
                "Monitor spiral alignment on next refill stop."
            )
            ms_notes.append(
                f"{prefix_ms}Pantauan berasaskan peraturan: Satu insiden gegelung tersangkut direkodkan ({coil_jam_codes[0]}). "
                "Periksa penjajaran spring semasa pengisian semula seterusnya."
            )

    # 3. Cash / DuitNow QR Payment Module Glitch Rule
    payment_codes = [
        code
        for code in normalised_codes
        if any(
            token in code
            for token in ("CASH_", "BILL_", "COIN_", "QR_", "PAYMENT_", "DUITNOW_")
        )
    ]
    for code in payment_codes:
        handled_codes.add(code)

    if payment_codes:
        severity = _max_severity(severity, "warning")
        total_risk_rm += RISK_PAYMENT_MODULE_EMERGENCY_RM
        spare_parts.append("1x PAYMENT-HARNESS-QR")
        triggered_rules.append("RULE_PAYMENT_MODULE_GLITCH")
        en_notes.append(
            f"{prefix_en}Rule-based alert: Cash/QR payment module glitch ({', '.join(dict.fromkeys(payment_codes))}). "
            f"Inspect acceptor and QR terminal to prevent RM {RISK_PAYMENT_MODULE_EMERGENCY_RM:.0f} repair downtime."
        )
        ms_notes.append(
            f"{prefix_ms}Amaran berasaskan peraturan: Gangguan modul pembayaran tunai/QR ({', '.join(dict.fromkeys(payment_codes))}). "
            f"Periksa penerima tunai dan terminal QR untuk mengelakkan kos pembaikan RM {RISK_PAYMENT_MODULE_EMERGENCY_RM:.0f}."
        )

    # 4. Graceful handling for unknown / unmapped .DEX fault codes
    unknown_codes = [code for code in normalised_codes if code not in handled_codes]
    if unknown_codes:
        unique_unknown = list(dict.fromkeys(unknown_codes))
        severity = _max_severity(severity, "watch")
        total_risk_rm += RISK_UNKNOWN_FAULT_WATCH_RM
        triggered_rules.append("RULE_UNKNOWN_FAULT_WATCH")
        en_notes.append(
            f"{prefix_en}Rule-based watch: Unmapped fault code(s) detected ({', '.join(unique_unknown)}). "
            f"Flagged for technician visual inspection (estimated RM {RISK_UNKNOWN_FAULT_WATCH_RM:.0f} diagnostic risk)."
        )
        ms_notes.append(
            f"{prefix_ms}Pantauan berasaskan peraturan: Kod ralat tidak berdaftar dikesan ({', '.join(unique_unknown)}). "
            f"Ditandakan untuk pemeriksaan juruteknik (anggaran risiko diagnostik RM {RISK_UNKNOWN_FAULT_WATCH_RM:.0f})."
        )

    if not triggered_rules:
        return HealthRuleAssessment(
            is_rule_based=True,
            severity="healthy",
            health_downtime_risk_rm=0.0,
            recommended_spare_part=None,
            spare_parts=[],
            triggered_rules=[],
            explanation_en=f"{prefix_en}Rule-based check: All temperature and .DEX fault telemetry are normal.",
            explanation_ms=f"{prefix_ms}Semakan berasaskan peraturan: Semua telemetri suhu dan log ralat .DEX adalah normal.",
        )

    unique_spare_parts = list(dict.fromkeys(spare_parts))
    return HealthRuleAssessment(
        is_rule_based=True,
        severity=severity,
        health_downtime_risk_rm=round(total_risk_rm, 2),
        recommended_spare_part=unique_spare_parts[0] if unique_spare_parts else None,
        spare_parts=unique_spare_parts,
        triggered_rules=triggered_rules,
        explanation_en=" ".join(en_notes),
        explanation_ms=" ".join(ms_notes),
    )