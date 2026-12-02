"""Deterministic pure-Python Combined Refill + Repair Route & Scarcity Optimiser (VEN-22).

Solves 2-20 Shah Alam stops in <5 ms with zero external C++ dependencies using:
1. Haversine distance with 1.25x Shah Alam urban road network factor.
2. Profit-vs-marginal-cost stop filtering + preventive repair detour bundling.
3. Nearest-Neighbor tour construction refined by deterministic 2-Opt local search.
4. Margin-prioritised warehouse scarcity allocation wired to `approval_policy.py`.
"""

from __future__ import annotations

import math
from uuid import uuid4

from app.ops.approval_policy import evaluate_approval_tier
from app.schemas.ops import (
    ApprovalEvaluationRequest,
    PlannedRouteStop,
    RoutePlanRequest,
    RoutePlanResponse,
    RouteStopSignal,
    ScarcityShortage,
)

# Operational cost assumptions (Malaysian Ringgit - RM)
EARTH_RADIUS_KM: float = 6371.0
SHAH_ALAM_ROAD_FACTOR: float = 1.25
TRAVEL_COST_PER_KM_RM: float = 1.20
FIXED_STOP_COST_RM: float = 18.00
DEFAULT_UNIT_MARGIN_RM: float = 1.50
MAX_TWO_OPT_PASSES: int = 50


def haversine_road_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Compute Shah Alam estimated road distance (km) via Haversine * 1.25."""
    if lat1 == lat2 and lng1 == lng2:
        return 0.0

    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)

    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * (math.sin(d_lambda / 2.0) ** 2)
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return EARTH_RADIUS_KM * c * SHAH_ALAM_ROAD_FACTOR


def _marginal_detour_km(
    lat: float,
    lng: float,
    anchor_coords: list[tuple[float, float]],
) -> float:
    """Estimate round-trip detour km to visit `(lat, lng)` from the nearest active point."""
    if not anchor_coords:
        return 0.0
    nearest_one_way = min(
        haversine_road_km(lat, lng, a_lat, a_lng) for a_lat, a_lng in anchor_coords
    )
    return 2.0 * nearest_one_way


def _allocate_warehouse_scarcity(
    stops: list[RouteStopSignal],
    warehouse_stock_by_sku: dict[str, int] | None,
) -> tuple[dict[str, dict[str, int]], list[ScarcityShortage]]:
    """Allocate scarce warehouse SKUs to highest-earning / highest-regret sites first."""
    allocations: dict[str, dict[str, int]] = {
        stop.machine_id: dict(stop.sku_demands) for stop in stops
    }
    if not warehouse_stock_by_sku:
        return allocations, []

    all_skus: set[str] = set(warehouse_stock_by_sku.keys())
    for stop in stops:
        all_skus.update(stop.sku_demands.keys())

    shortages: list[ScarcityShortage] = []

    for sku in sorted(all_skus):
        demanding_stops = [
            stop for stop in stops if stop.sku_demands.get(sku, 0) > 0
        ]
        total_requested = sum(stop.sku_demands[sku] for stop in demanding_stops)
        if total_requested <= 0:
            continue

        if sku not in warehouse_stock_by_sku:
            continue

        available = max(0, int(warehouse_stock_by_sku[sku]))
        if available >= total_requested:
            continue

        ranked_stops = sorted(
            demanding_stops,
            key=lambda s: (
                -s.unit_margin_by_sku_rm.get(sku, DEFAULT_UNIT_MARGIN_RM),
                -(
                    s.total_stockout_regret_rm
                    / max(1, s.total_recommended_units, s.sku_demands.get(sku, 1))
                ),
                s.machine_id,
            ),
        )

        remaining = available
        top_sites: list[str] = []
        for stop in ranked_stops:
            req_qty = stop.sku_demands[sku]
            granted = min(req_qty, remaining)
            allocations[stop.machine_id][sku] = granted
            remaining -= granted
            if granted > 0:
                top_sites.append(stop.machine_name)

        shortages.append(
            ScarcityShortage(
                sku_code=sku,
                requested=total_requested,
                available=available,
                allocated_to_top_sites=top_sites,
            )
        )

    return allocations, shortages


def _select_profitable_stops(
    depot_lat: float,
    depot_lng: float,
    stops: list[RouteStopSignal],
    allocations: dict[str, dict[str, int]],
) -> list[RouteStopSignal]:
    """Select stops whose expected value exceeds marginal visit/detour cost."""
    candidates: list[tuple[float, RouteStopSignal]] = []
    for stop in stops:
        effective_units = (
            sum(allocations[stop.machine_id].values())
            if stop.sku_demands
            else stop.total_recommended_units
        )
        has_repair = stop.health_downtime_risk_rm > 0.0 or bool(stop.recommended_spare_part)
        if effective_units <= 0 and not has_repair:
            continue

        if stop.sku_demands and sum(stop.sku_demands.values()) > 0:
            fill_ratio = effective_units / sum(stop.sku_demands.values())
            effective_regret = stop.total_stockout_regret_rm * fill_ratio
        else:
            effective_regret = stop.total_stockout_regret_rm

        total_benefit = effective_regret + stop.health_downtime_risk_rm
        candidates.append((total_benefit, stop))

    candidates.sort(key=lambda item: (-item[0], item[1].machine_id))

    selected: list[RouteStopSignal] = []
    anchors: list[tuple[float, float]] = [(depot_lat, depot_lng)]

    for total_benefit, stop in candidates:
        detour_km = _marginal_detour_km(stop.lat, stop.lng, anchors)
        marginal_cost_rm = FIXED_STOP_COST_RM + (detour_km * TRAVEL_COST_PER_KM_RM)
        if total_benefit > marginal_cost_rm:
            selected.append(stop)
            anchors.append((stop.lat, stop.lng))

    return selected


def _build_distance_matrix(
    depot_lat: float,
    depot_lng: float,
    stops: list[RouteStopSignal],
) -> list[list[float]]:
    """Precompute pairwise road distances (index 0 = depot, 1..N = stops)."""
    coords = [(depot_lat, depot_lng)] + [(s.lat, s.lng) for s in stops]
    n = len(coords)
    matrix = [[0.0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i + 1, n):
            d = haversine_road_km(coords[i][0], coords[i][1], coords[j][0], coords[j][1])
            matrix[i][j] = d
            matrix[j][i] = d
    return matrix


def _nearest_neighbor_order(dist: list[list[float]]) -> list[int]:
    """Construct initial tour starting from depot (index 0) over stop indices 1..N."""
    n = len(dist)
    unvisited = set(range(1, n))
    tour: list[int] = []
    current = 0
    while unvisited:
        nxt = min(unvisited, key=lambda idx: (dist[current][idx], idx))
        tour.append(nxt)
        unvisited.remove(nxt)
        current = nxt
    return tour


def _two_opt_improve(tour: list[int], dist: list[list[float]]) -> list[int]:
    """Deterministic 2-Opt local search on an open route starting at depot (index 0)."""
    best = list(tour)
    n = len(best)
    if n < 3:
        return best

    for _ in range(MAX_TWO_OPT_PASSES):
        improved = False
        for i in range(n - 1):
            prev_node = 0 if i == 0 else best[i - 1]
            for k in range(i + 1, n):
                next_node = best[k + 1] if k + 1 < n else None

                current_edges = dist[prev_node][best[i]] + (
                    dist[best[k]][next_node] if next_node is not None else 0.0
                )
                swapped_edges = dist[prev_node][best[k]] + (
                    dist[best[i]][next_node] if next_node is not None else 0.0
                )

                if swapped_edges + 1e-9 < current_edges:
                    best[i : k + 1] = reversed(best[i : k + 1])
                    improved = True
        if not improved:
            break

    return best


def optimize_combined_route(
    payload: RoutePlanRequest,
    *,
    tier1_limit_rm: float = 350.0,
    plan_id: str | None = None,
) -> RoutePlanResponse:
    """Solve combined refill + preventive repair routing and warehouse scarcity allocation."""
    allocations, shortages = _allocate_warehouse_scarcity(
        stops=payload.stops,
        warehouse_stock_by_sku=payload.warehouse_stock_by_sku,
    )

    selected_stops = _select_profitable_stops(
        depot_lat=payload.depot_lat,
        depot_lng=payload.depot_lng,
        stops=payload.stops,
        allocations=allocations,
    )

    if not selected_stops:
        resolved_plan_id = plan_id or f"plan-{uuid4().hex[:12]}"
        has_shortage = len(shortages) > 0
        approval_eval = evaluate_approval_tier(
            request=ApprovalEvaluationRequest(
                plan_id=resolved_plan_id,
                action_type="scarcity_po" if has_shortage else "routine_restock",
                estimated_cost_rm=0.0,
                contains_warehouse_shortage=has_shortage,
                critical_health_flag=False,
            ),
            tier1_limit_rm=tier1_limit_rm,
        )
        return RoutePlanResponse(
            ordered_stops=[],
            total_distance_km=0.0,
            estimated_travel_cost_rm=0.0,
            estimated_stop_cost_rm=0.0,
            prevented_emergency_cost_rm=0.0,
            scarcity_shortages=shortages,
            approval_evaluation=approval_eval,
        )

    dist_matrix = _build_distance_matrix(
        depot_lat=payload.depot_lat,
        depot_lng=payload.depot_lng,
        stops=selected_stops,
    )
    nn_tour = _nearest_neighbor_order(dist_matrix)
    optimized_tour = _two_opt_improve(nn_tour, dist_matrix)

    ordered_stops: list[PlannedRouteStop] = []
    remaining_vehicle_units = payload.vehicle_capacity_units
    prev_idx = 0
    total_distance_km = 0.0
    prevented_emergency_cost_rm = 0.0
    has_bundled_repair = False
    has_critical_health = False

    for seq, stop_idx in enumerate(optimized_tour, start=1):
        stop = selected_stops[stop_idx - 1]
        leg_km = round(dist_matrix[prev_idx][stop_idx], 2)
        total_distance_km += dist_matrix[prev_idx][stop_idx]
        prev_idx = stop_idx

        if stop.sku_demands:
            raw_sku_alloc = allocations[stop.machine_id]
            capped_sku_alloc: dict[str, int] = {}
            units_loaded = 0
            for sku, qty in raw_sku_alloc.items():
                take = min(qty, max(0, remaining_vehicle_units - units_loaded))
                if take > 0:
                    capped_sku_alloc[sku] = take
                    units_loaded += take
        else:
            capped_sku_alloc = {}
            units_loaded = min(stop.total_recommended_units, remaining_vehicle_units)

        remaining_vehicle_units = max(0, remaining_vehicle_units - units_loaded)

        needs_repair = stop.health_downtime_risk_rm > 0.0 or bool(stop.recommended_spare_part)
        needs_refill = units_loaded > 0

        if needs_refill and needs_repair:
            action_type = "refill_and_repair"
        elif needs_repair:
            action_type = "repair"
        else:
            action_type = "refill"

        spare_parts = [stop.recommended_spare_part] if stop.recommended_spare_part else []
        if needs_repair:
            has_bundled_repair = True
            prevented_emergency_cost_rm += stop.health_downtime_risk_rm
            if stop.health_downtime_risk_rm >= 280.0:
                has_critical_health = True

        ordered_stops.append(
            PlannedRouteStop(
                sequence=seq,
                machine_id=stop.machine_id,
                machine_name=stop.machine_name,
                lat=stop.lat,
                lng=stop.lng,
                leg_km=leg_km,
                action_type=action_type,
                recommended_units=units_loaded,
                allocated_units_by_sku=capped_sku_alloc,
                is_bundled_repair=needs_repair,
                spare_parts=spare_parts,
                stockout_regret_rm=round(stop.total_stockout_regret_rm, 2),
                health_downtime_risk_rm=round(stop.health_downtime_risk_rm, 2),
            )
        )

    total_distance_rounded = round(total_distance_km, 2)
    estimated_travel_cost_rm = round(total_distance_km * TRAVEL_COST_PER_KM_RM, 2)
    estimated_stop_cost_rm = round(len(ordered_stops) * FIXED_STOP_COST_RM, 2)
    total_estimated_cost_rm = round(estimated_travel_cost_rm + estimated_stop_cost_rm, 2)
    prevented_emergency_rounded = round(prevented_emergency_cost_rm, 2)

    has_shortage = len(shortages) > 0
    if has_shortage:
        eval_action_type = "scarcity_po"
    elif has_bundled_repair:
        eval_action_type = "maintenance_bundle"
    else:
        eval_action_type = "routine_restock"

    resolved_plan_id = plan_id or f"plan-{uuid4().hex[:12]}"
    approval_eval = evaluate_approval_tier(
        request=ApprovalEvaluationRequest(
            plan_id=resolved_plan_id,
            action_type=eval_action_type,
            estimated_cost_rm=total_estimated_cost_rm,
            contains_warehouse_shortage=has_shortage,
            critical_health_flag=has_critical_health,
        ),
        tier1_limit_rm=tier1_limit_rm,
    )

    return RoutePlanResponse(
        ordered_stops=ordered_stops,
        total_distance_km=total_distance_rounded,
        estimated_travel_cost_rm=estimated_travel_cost_rm,
        estimated_stop_cost_rm=estimated_stop_cost_rm,
        prevented_emergency_cost_rm=prevented_emergency_rounded,
        scarcity_shortages=shortages,
        approval_evaluation=approval_eval,
    )
