import Link from "next/link";
import { pageContext } from "@/core/context";
import { TRIP_STATUSES } from "@/core/shipping";
import { listMyTrips } from "@/modules/distribution";
import { Screen } from "./screen";

const BADGES = {
  DRAFT: "badge-warning",
  ON_ROUTE: "badge-primary",
  DONE: "badge-success",
  CANCELLED: "badge-error",
};

export default async function MyTripsPage() {
  const ctx = await pageContext("delivery.drive");
  const trips = await listMyTrips(ctx);
  return (
    <Screen title="Mis viajes">
      {!trips.length && (
        <p className="surface p-4">
          No tienes viajes. Si te asignaron uno y no aparece, pide que liguen tu usuario a tu ficha
          de chofer, en Flota.
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {trips.map((t) => (
          <li key={t.id}>
            <Link href={`/mis-viajes/${t.id}`} className="surface flex flex-col gap-1 p-4">
              <span className="flex items-center justify-between gap-2 font-semibold">
                {t.folio}
                <span className={`badge badge-soft ${BADGES[t.status]}`}>
                  {t.status === "DRAFT" ? "Por salir" : TRIP_STATUSES[t.status]}
                </span>
              </span>
              <span>
                {t.date} · {t.vehicle}
              </span>
              <span className="text-sm opacity-70">
                {t.status === "DRAFT"
                  ? `${t.orders} ${t.orders === 1 ? "entrega" : "entregas"}`
                  : `${t.delivered} de ${t.orders} entregas hechas`}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Screen>
  );
}
