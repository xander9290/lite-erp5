import { addDays } from "@/core/dates";

export type State = "expired" | "soon" | "valid";
const URGENCY: State[] = ["expired", "soon", "valid"];

/** Estado de una licencia o póliza; el día en que vence todavía vale. */
export function expiryState(date: string, today: string): State {
  if (date < today) return "expired";
  return date <= addDays(today, 30) ? "soon" : "valid";
}

export type Next = { type: string; nextDate: string; nextOdometer: number | null };

/** Un próximo servicio puede tocar por fecha, por kilometraje o por lo que llegue primero. */
function nextState({ nextDate, nextOdometer }: Next, odometer: number | null, today: string) {
  const states: State[] = [nextDate ? expiryState(nextDate, today) : "valid"];
  if (nextOdometer !== null && odometer !== null)
    states.push(
      odometer >= nextOdometer ? "expired" : odometer >= nextOdometer - 1000 ? "soon" : "valid",
    );
  return URGENCY.find((s) => states.includes(s))!;
}

/** De lo que pidió el último servicio de cada tipo, lo más urgente. */
export const mostUrgent = (last: Next[], odometer: number | null, today: string) =>
  last
    .filter((s) => s.nextDate || s.nextOdometer !== null)
    .map((s) => ({ ...s, state: nextState(s, odometer, today) }))
    .sort(
      (a, b) =>
        URGENCY.indexOf(a.state) - URGENCY.indexOf(b.state) ||
        (a.nextDate || "9999").localeCompare(b.nextDate || "9999") ||
        (a.nextOdometer ?? Infinity) - (b.nextOdometer ?? Infinity),
    )[0];

export type NextService = ReturnType<typeof mostUrgent>;
