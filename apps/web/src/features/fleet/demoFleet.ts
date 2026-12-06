/** Map centre used before an owner's machines are pinned: Shah Alam, Selangor (degrees). */
export const SHAH_ALAM_CENTER: [number, number] = [3.0733, 101.5185];

/** Number of machines in the old 20-machine Shah Alam sample fleet (VM-01 to VM-20). */
const SAMPLE_FLEET_SIZE = 20;

/**
 * Machine codes of the old Shah Alam sample fleet. Trips saved with only these
 * codes are sample trips, so the approval inbox can label them honestly.
 */
export const SAMPLE_MACHINE_CODES: ReadonlySet<string> = new Set(
  Array.from({ length: SAMPLE_FLEET_SIZE }, (_, index) => `VM-${String(index + 1).padStart(2, "0")}`),
);
