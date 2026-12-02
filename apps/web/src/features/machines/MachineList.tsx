import { MapPin } from "lucide-react";
import { Card } from "../../components/Card";
import { useLanguage } from "../../i18n/LanguageContext";
import { formatText } from "../../lib/format";
import type { MachineWithSlots } from "../../lib/supabase";

interface MachineListProps {
  machines: MachineWithSlots[];
}

/**
 * Read-only summary of the owner's machines and slots.
 * The 30-second stock update grid replaces the slot rows in VEN-20.
 */
export function MachineList({ machines }: MachineListProps) {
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

            <h3 className="mt-4 text-sm font-bold text-ink">{t.machines.slotsHeading}</h3>
            <ul className="mt-2 divide-y divide-border rounded-md border border-border">
              {machine.slots.map((slot) => (
                <li
                  key={slot.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5 text-sm"
                >
                  <span className="min-w-0 font-medium text-ink">
                    <span className="mr-2 text-muted">{slot.selection_code}</span>
                    {slot.product_name}
                  </span>
                  <span className="text-muted">
                    {formatText(t.machines.stockOf, {
                      stock: slot.current_stock,
                      capacity: slot.capacity,
                    })}
                    {" · "}
                    {formatText(t.machines.sellPrice, {
                      price: slot.retail_price_rm.toFixed(2),
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </li>
      ))}
    </ul>
  );
}
