import stockout from "../../../../../sample-data/sample_machine_04_stockout.dex?raw";
import coolingDrift from "../../../../../sample-data/sample_machine_08_cooling_drift.dex?raw";

/** Bundled demo fixtures used by both the sample buttons and drop-zone detection. */
export const SAMPLE_AUDITS = [
  { filename: "sample_machine_04_stockout.dex", content: stockout, label: "sampleStockout" },
  { filename: "sample_machine_08_cooling_drift.dex", content: coolingDrift, label: "sampleCooling" },
] as const;

export type SampleAudit = (typeof SAMPLE_AUDITS)[number];

/** Identifies sample content even if a fixture was renamed or saved with Windows line endings. */
export function isSampleAudit(content: string): boolean {
  const normalize = (value: string) => value.replace(/\r\n/g, "\n").trim();
  const normalized = normalize(content);
  return SAMPLE_AUDITS.some((sample) => normalize(sample.content) === normalized);
}
