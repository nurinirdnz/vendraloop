interface MetricListProps {
  readings: readonly (readonly [label: string, value: string])[];
}

/** Keeps metric labels and values paired in a grid that wraps on narrower screens. */
export function MetricList({ readings }: MetricListProps) {
  return (
    <dl className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2 text-sm md:grid-cols-3">
      {readings.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="break-words text-xs text-muted">{label}</dt>
          <dd className="break-words font-medium tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
