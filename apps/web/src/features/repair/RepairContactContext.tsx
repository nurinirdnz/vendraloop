import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { loadRepairContact, saveRepairContact, type RepairContact } from "../../lib/ownerSettings";

/** Loading the saved repair person: still loading, loaded, or could not load. */
export type RepairContactStatus = "loading" | "ready" | "error";

/** The owner's repair person, shared by every machine card on the page. */
export interface RepairContactState {
  contact: RepairContact | null;
  status: RepairContactStatus;
  /** Saves to the owner's account, then updates every card. Throws if the save fails. */
  save: (contact: RepairContact) => Promise<void>;
}

const RepairContactContext = createContext<RepairContactState | null>(null);

interface RepairContactProviderProps {
  ownerId: string;
  children: ReactNode;
}

/**
 * Loads the owner's repair person once for the whole Machines page (one
 * request, not one per machine) and shares it, so saving it on one machine
 * card shows it on all of them.
 */
export function RepairContactProvider({ ownerId, children }: RepairContactProviderProps) {
  const [contact, setContact] = useState<RepairContact | null>(null);
  const [status, setStatus] = useState<RepairContactStatus>("loading");

  useEffect(() => {
    let active = true;
    setStatus("loading");
    loadRepairContact(ownerId)
      .then((saved) => {
        if (!active) return;
        setContact(saved);
        setStatus("ready");
      })
      .catch(() => {
        if (active) setStatus("error");
      });
    return () => {
      active = false;
    };
  }, [ownerId]);

  const save = async (next: RepairContact): Promise<void> => {
    await saveRepairContact(ownerId, next);
    setContact(next);
    setStatus("ready");
  };

  return (
    <RepairContactContext.Provider value={{ contact, status, save }}>
      {children}
    </RepairContactContext.Provider>
  );
}

/**
 * The shared repair person, or null outside `RepairContactProvider` (then the
 * "Send to repair person" part is simply not shown).
 */
export function useRepairContact(): RepairContactState | null {
  return useContext(RepairContactContext);
}
