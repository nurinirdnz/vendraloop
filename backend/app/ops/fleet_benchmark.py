"""Simulated 4-Way Shah Alam Fleet Benchmark Engine (VEN-35).

Runs an identical 14-day synthetic 20-machine Shah Alam demand and cooling-fault
sequence across four operational policies from the Hicom-Glenmarie depot:
1. Fixed 3-Day Schedule (`fixed_3day`)
2. Basic 30% Alerts (`basic_30pct`)
3. Separate Refill & Repair (`separate_refill_repair`)
4. VendraLoop Combined Plan (`vendraloop_combined`)

All figures are explicitly tagged `provenance="simulated_shah_alam_benchmark"`
with bilingual EN/BM disclaimers so simulated results are never confused with
live pilot measurements.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.ops.route_optimizer import (
    FIXED_STOP_COST_RM,
    TRAVEL_COST_PER_KM_RM,
    haversine_road_km,
)
from app.schemas.ops import BenchmarkPolicyRow, FleetBenchmarkResponse

SIMULATION_DAYS: int = 14
DEPOT_LAT: float = 3.08670
DEPOT_LNG: float = 101.56420
MACHINE_CAPACITY_UNITS: int = 180
REORDER_THRESHOLD_RATIO: float = 0.30
EMERGENCY_REPAIR_PENALTY_RM: float = 340.00
PREVENTIVE_REPAIR_PART_RM: float = 65.00
UNIT_LOST_MARGIN_RM: float = 1.65

DISCLAIMER_EN: str = (
    "Simulated 14-day benchmark across a 20-machine Shah Alam fleet from Hicom-Glenmarie depot "
    "under identical demand spikes and cooling-drift fault sequences (not live pilot telemetry)."
)
DISCLAIMER_MS: str = (
    "Penanda aras simulasi 14 hari bagi armada 20 mesin di Shah Alam dari depoh Hicom-Glenmarie "
    "di bawah lonjakan permintaan dan jujukan kerosakan penyejuk yang sama (bukan telemetri rintis langsung)."
)


@dataclass(frozen=True)
class _SimulatedSite:
    machine_id: str
    lat: float
    lng: float
    daily_demand_units: int
    fault_day: int | None


SHAH_ALAM_FLEET: tuple[_SimulatedSite, ...] = (
    _SimulatedSite("vm-01", 3.06720, 101.49980, 42, None),
    _SimulatedSite("vm-02", 3.06510, 101.50340, 38, None),
    _SimulatedSite("vm-03", 3.07040, 101.49810, 35, None),
    _SimulatedSite("vm-04", 3.06860, 101.50150, 46, 5),
    _SimulatedSite("vm-05", 3.07480, 101.48890, 40, None),
    _SimulatedSite("vm-06", 3.07850, 101.49120, 34, None),
    _SimulatedSite("vm-07", 3.06530, 101.48360, 39, None),
    _SimulatedSite("vm-08", 3.07190, 101.48970, 44, 7),
    _SimulatedSite("vm-09", 3.06280, 101.48210, 41, 10),
    _SimulatedSite("vm-10", 3.08420, 101.52340, 36, None),
    _SimulatedSite("vm-11", 3.08260, 101.52180, 33, None),
    _SimulatedSite("vm-12", 3.08010, 101.54530, 37, None),
    _SimulatedSite("vm-13", 3.07740, 101.55120, 45, None),
    _SimulatedSite("vm-14", 3.07890, 101.55350, 43, None),
    _SimulatedSite("vm-15", 3.07310, 101.51840, 40, 8),
    _SimulatedSite("vm-16", 3.07150, 101.51690, 35, None),
    _SimulatedSite("vm-17", 3.07440, 101.52060, 38, None),
    _SimulatedSite("vm-18", 3.05280, 101.49190, 34, 11),
    _SimulatedSite("vm-19", 3.05540, 101.52480, 36, None),
    _SimulatedSite("vm-20", 3.08670, 101.56420, 32, None),
)

# Deterministic daily demand multipliers (weekend / heatwave / exam-week surges)
DAILY_DEMAND_MULTIPLIER: tuple[float, ...] = (
    1.00, 1.05, 1.10, 0.95, 1.25, 1.35, 1.20,
    1.00, 1.08, 1.30, 1.15, 0.98, 1.28, 1.22,
)


def _route_km_for_subset(sites: list[_SimulatedSite]) -> float:
    """Compute greedy nearest-neighbor open tour road distance (km) from depot."""
    if not sites:
        return 0.0
    remaining = list(sites)
    cur_lat, cur_lng = DEPOT_LAT, DEPOT_LNG
    total_km = 0.0
    while remaining:
        nxt = min(
            remaining,
            key=lambda s: (haversine_road_km(cur_lat, cur_lng, s.lat, s.lng), s.machine_id),
        )
        total_km += haversine_road_km(cur_lat, cur_lng, nxt.lat, nxt.lng)
        cur_lat, cur_lng = nxt.lat, nxt.lng
        remaining.remove(nxt)
    return total_km


def _simulate_policy(policy_mode: str) -> BenchmarkPolicyRow:
    """Simulate 14 days under one dispatch/maintenance policy."""
    stock: dict[str, int] = {s.machine_id: int(MACHINE_CAPACITY_UNITS * 0.85) for s in SHAH_ALAM_FLEET}
    fault_resolved: dict[str, bool] = {s.machine_id: False for s in SHAH_ALAM_FLEET}

    total_visits = 0
    total_km = 0.0
    missed_units = 0
    emergency_repairs = 0
    maintenance_cost_rm = 0.0
    total_decisions = 0
    auto_decisions = 0

    for day_idx in range(SIMULATION_DAYS):
        day_num = day_idx + 1
        mult = DAILY_DEMAND_MULTIPLIER[day_idx]

        refill_stops: list[_SimulatedSite] = []
        repair_stops: list[_SimulatedSite] = []

        for site in SHAH_ALAM_FLEET:
            has_active_fault = (
                site.fault_day is not None
                and day_num >= site.fault_day
                and not fault_resolved[site.machine_id]
            )
            early_warning_active = (
                site.fault_day is not None
                and day_num >= (site.fault_day - 2)
                and not fault_resolved[site.machine_id]
            )

            # Determine dispatch triggers per policy
            if policy_mode == "fixed_3day":
                if day_num % 3 == 0:
                    refill_stops.append(site)
                    total_decisions += 1
                if has_active_fault:
                    repair_stops.append(site)
                    emergency_repairs += 1
                    maintenance_cost_rm += EMERGENCY_REPAIR_PENALTY_RM
                    fault_resolved[site.machine_id] = True
                    total_decisions += 1

            elif policy_mode == "basic_30pct":
                if stock[site.machine_id] <= int(MACHINE_CAPACITY_UNITS * REORDER_THRESHOLD_RATIO):
                    refill_stops.append(site)
                    total_decisions += 1
                    auto_decisions += 1
                if has_active_fault:
                    repair_stops.append(site)
                    emergency_repairs += 1
                    maintenance_cost_rm += EMERGENCY_REPAIR_PENALTY_RM
                    fault_resolved[site.machine_id] = True
                    total_decisions += 1

            elif policy_mode == "separate_refill_repair":
                projected_need = int(round(site.daily_demand_units * mult * 1.4))
                if stock[site.machine_id] < projected_need:
                    refill_stops.append(site)
                    total_decisions += 1
                    auto_decisions += 1
                if early_warning_active:
                    repair_stops.append(site)
                    maintenance_cost_rm += PREVENTIVE_REPAIR_PART_RM
                    fault_resolved[site.machine_id] = True
                    total_decisions += 1

            elif policy_mode == "vendraloop_combined":
                projected_need = int(round(site.daily_demand_units * mult * 1.4))
                needs_refill = stock[site.machine_id] < projected_need
                if needs_refill or early_warning_active:
                    refill_stops.append(site)
                    total_decisions += 1
                    # Tier-1 auto-approval when routine or low-cost bundled repair
                    if not early_warning_active:
                        auto_decisions += 1
                if early_warning_active:
                    maintenance_cost_rm += PREVENTIVE_REPAIR_PART_RM
                    fault_resolved[site.machine_id] = True

        # Execute van / technician travel
        if policy_mode == "vendraloop_combined":
            total_visits += len(refill_stops)
            total_km += _route_km_for_subset(refill_stops)
            for site in refill_stops:
                stock[site.machine_id] = MACHINE_CAPACITY_UNITS
        else:
            combined_unique_refills = refill_stops
            total_visits += len(combined_unique_refills) + len(repair_stops)
            total_km += _route_km_for_subset(combined_unique_refills)
            total_km += _route_km_for_subset(repair_stops)
            for site in combined_unique_refills:
                stock[site.machine_id] = MACHINE_CAPACITY_UNITS

        # Consume daily customer demand after morning replenishment
        for site in SHAH_ALAM_FLEET:
            demand = int(round(site.daily_demand_units * mult))
            served = min(stock[site.machine_id], demand)
            missed_units += demand - served
            stock[site.machine_id] -= served

    missed_sales_rm = round(missed_units * UNIT_LOST_MARGIN_RM, 2)
    travel_and_stop_rm = (total_km * TRAVEL_COST_PER_KM_RM) + (total_visits * FIXED_STOP_COST_RM)
    total_cost_rm = round(travel_and_stop_rm + missed_sales_rm + maintenance_cost_rm, 2)
    automated_pct = round((auto_decisions / max(1, total_decisions)) * 100.0, 1)

    labels = {
        "fixed_3day": "Fixed 3-Day Schedule",
        "basic_30pct": "Basic 30% Alerts",
        "separate_refill_repair": "Separate Refill & Repair",
        "vendraloop_combined": "VendraLoop Combined Plan",
    }
    return BenchmarkPolicyRow(
        policy_key=policy_mode,
        policy_name=labels[policy_mode],
        visits=total_visits,
        total_distance_km=round(total_km, 2),
        missed_sales_rm=missed_sales_rm,
        emergency_repairs=emergency_repairs,
        total_cost_rm=total_cost_rm,
        automated_tasks_pct=automated_pct,
    )


def run_shah_alam_fleet_benchmark() -> FleetBenchmarkResponse:
    """Return deterministic 4-way simulated Shah Alam fleet benchmark results."""
    policies = [
        _simulate_policy("fixed_3day"),
        _simulate_policy("basic_30pct"),
        _simulate_policy("separate_refill_repair"),
        _simulate_policy("vendraloop_combined"),
    ]
    return FleetBenchmarkResponse(
        provenance="simulated_shah_alam_benchmark",
        disclaimer_en=DISCLAIMER_EN,
        disclaimer_ms=DISCLAIMER_MS,
        policies=policies,
    )
