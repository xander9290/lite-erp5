import { dateText, showDate, today } from "@/core/dates";
import { SERVICE_TYPES, type ServiceType } from "@/core/fleet";
import { expiryState, type NextService, type State } from "../expiry";

const STATES = {
  valid: { label: "Vigente", badge: "badge-success" },
  soon: { label: "Por vencer", badge: "badge-warning" },
  expired: { label: "Vencida", badge: "badge-error" },
};

export const km = (n: number | null) => (n === null ? "" : `${n.toLocaleString("es-MX")} km`);

function Badge({ state, label = STATES[state].label }: { state: State; label?: string }) {
  return <span className={`badge badge-soft badge-sm ${STATES[state].badge}`}>{label}</span>;
}

/** Vencimiento de una licencia o póliza. */
export function Expiry({ date }: { date: Date | null }) {
  if (!date) return null;
  const text = dateText(date);
  return (
    <span className="whitespace-nowrap">
      {showDate(text)} <Badge state={expiryState(text, today())} />
    </span>
  );
}

/** Próximo servicio de un vehículo: cuándo toca y de qué tipo. */
export function NextServiceText({ next }: { next: NextService | undefined }) {
  if (!next) return null;
  const when = [next.nextDate && showDate(next.nextDate), km(next.nextOdometer)].filter(Boolean);
  return (
    <span className="whitespace-nowrap" title={SERVICE_TYPES[next.type as ServiceType]}>
      {when.join(" o ")}{" "}
      <Badge state={next.state} label={next.state === "expired" ? "Vencido" : undefined} />
    </span>
  );
}
