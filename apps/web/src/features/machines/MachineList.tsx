import { MapPin } from "lucide-react";
import { Card } from "../../components/Card";
import { useLanguage } from "../../i18n/LanguageContext";
import { formatText } from "../../lib/format";
import type { MachineWithSlots } from "../../lib/supabase";
import { QuickHealthReport } from "./QuickHealthReport";
import { SlotGrid } from "./SlotGrid";

interface MachineListProps {
  ownerId: string;
  machines: MachineWithSlots[];
}

/**
 * One card per machine with the 30-second stock grid and the 1-tap problem report.
 */
export function MachineList({ ownerId, machines }: MachineListProps) {
  const { t } = useLanguage();

  return (
    <ul className="space-y-4">
      {machines.map((machine) => (
        <li key={machine.id}>
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">
                  {machine.name}
                </h2>
                <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
                  <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="break-words">{machine.location_name}</span>
                </p>
              </div>
              <span className="rounded-sm border border-border bg-canvas px-2 py-0.5 text-xs font-medium text-muted">
                {formatText(t.machines.machineCode, { code: machine.machine_code })}
              </span>
            </div>

            <div className="mt-5">
              <SlotGrid ownerId={ownerId} machineId={machine.id} slots={machine.slots} />
            </div>

            <div className="mt-6 border-t border-border pt-5">
              <QuickHealthReport ownerId={ownerId} machineId={machine.id} />
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}
