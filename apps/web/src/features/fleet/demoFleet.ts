export const SHAH_ALAM_CENTER: [number, number] = [3.0733, 101.5185];
export const DEPOT = { name: "Hicom-Glenmarie Depot", lat: 3.0867, lng: 101.5642 };
export const SPARKLING_WATER_SKU = "SKU-SPARKLING";

const SITES = [
  ["VM-01", "UiTM Perpustakaan Tun Abdul Razak", 3.06720, 101.49980],
  ["VM-02", "UiTM Kolej Perindu", 3.06510, 101.50340],
  ["VM-03", "UiTM Fakulti Kejuruteraan", 3.07040, 101.49810],
  ["VM-04", "UiTM FSKM Computing Block", 3.06860, 101.50150],
  ["VM-05", "Jakel Mall Seksyen 7", 3.07480, 101.48890],
  ["VM-06", "Unisel Shah Alam Campus", 3.07850, 101.49120],
  ["VM-07", "i-City Theme Park Walk", 3.06530, 101.48360],
  ["VM-08", "Hospital Shah Alam Lobby", 3.07190, 101.48970],
  ["VM-09", "Central i-City Mall LG", 3.06280, 101.48210],
  ["VM-10", "Plaza Shah Alam Atrium", 3.08420, 101.52340],
  ["VM-11", "Concorde Hotel Shah Alam", 3.08260, 101.52180],
  ["VM-12", "Stadium Malawati Concourse", 3.08010, 101.54530],
  ["VM-13", "AEON Mall Shah Alam", 3.07740, 101.55120],
  ["VM-14", "MSU Campus Main Lobby", 3.07890, 101.55350],
  ["VM-15", "SACC Mall Central Court", 3.07310, 101.51840],
  ["VM-16", "Kompleks PKNS Shah Alam", 3.07150, 101.51690],
  ["VM-17", "Avisena Specialist Hospital", 3.07440, 101.52060],
  ["VM-18", "Stesen KTM Padang Jawa", 3.05280, 101.49190],
  ["VM-19", "Stesen KTM Shah Alam", 3.05540, 101.52480],
  ["VM-20", "Hicom-Glenmarie Logistics Depot", 3.08670, 101.56420],
] as const;

// Sample demand, margin and stockout risk for the demonstration, in units and RM.
const REFILL_DEMAND: Record<string, { units: number; marginRm: number; regretRm: number }> = {
  "VM-04": { units: 12, marginRm: 2.4, regretRm: 48 },
  "VM-05": { units: 12, marginRm: 2, regretRm: 38 },
  "VM-08": { units: 12, marginRm: 1.8, regretRm: 16 },
  "VM-09": { units: 12, marginRm: 1.7, regretRm: 32 },
  "VM-15": { units: 12, marginRm: 1.5, regretRm: 29 },
};

const HOSPITAL_MACHINE = "VM-08";

export interface DemoMachine {
  machine_id: string;
  machine_name: string;
  lat: number;
  lng: number;
  total_stockout_regret_rm: number;
  health_downtime_risk_rm: number;
  total_recommended_units: number;
  recommended_spare_part: string | null;
  sku_demands: Record<string, number>;
  unit_margin_by_sku_rm: Record<string, number>;
}

// Locations and machine IDs match the VEN-10 Supabase seed.
// Demand and the Hospital Shah Alam cooling warning are simulated demo inputs.
export const DEMO_MACHINES: DemoMachine[] = SITES.map(([code, name, lat, lng]): DemoMachine => {
  const demand = REFILL_DEMAND[code];
  const needsRepair = code === HOSPITAL_MACHINE;

  return {
    machine_id: code,
    machine_name: name,
    lat,
    lng,
    total_stockout_regret_rm: demand?.regretRm ?? 0,
    health_downtime_risk_rm: needsRepair ? 280 : 0,
    total_recommended_units: demand?.units ?? 0,
    recommended_spare_part: needsRepair ? "1x RELAY-C12" : null,
    sku_demands: demand ? { [SPARKLING_WATER_SKU]: demand.units } : {},
    unit_margin_by_sku_rm: demand ? { [SPARKLING_WATER_SKU]: demand.marginRm } : {},
  };
});
