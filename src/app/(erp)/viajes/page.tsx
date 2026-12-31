import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { TRIP_STATUSES } from "@/core/shipping";
import { listTrips } from "@/modules/distribution";
import { driverOptions, vehicleOptions } from "@/modules/fleet";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

const BADGES = {
  DRAFT: "badge-ghost",
  ON_ROUTE: "badge-primary",
  DONE: "badge-success",
  CANCELLED: "badge-error",
};

export default async function TripsPage({ searchParams }: PageProps<"/viajes">) {
  const ctx = await pageContext("delivery.read");
  const params = await listParams(searchParams, ["estado", "chofer", "vehiculo"]);
  const [trips, drivers, vehicles] = await Promise.all([
    listTrips(ctx, params),
    driverOptions(ctx, "", true),
    vehicleOptions(ctx, "", true),
  ]);
  return (
    <Sheet
      fill
      title="Viajes"
      action={
        can(ctx.permissions, "delivery.write") && { href: "/viajes/nuevo", label: "Nuevo viaje" }
      }
    >
      <DataTable
        path="/viajes"
        params={params}
        dates
        filters={[
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Todos los estados" },
              { value: "borrador", label: "Borrador" },
              { value: "en-ruta", label: "En ruta" },
              { value: "terminado", label: "Terminado" },
              { value: "cancelado", label: "Cancelado" },
            ],
          },
          {
            name: "chofer",
            label: "Chofer",
            options: [{ value: "", label: "Todos los choferes" }, ...drivers],
          },
          {
            name: "vehiculo",
            label: "Vehículo",
            options: [{ value: "", label: "Todos los vehículos" }, ...vehicles],
          },
        ]}
        {...trips}
        columns={[
          { label: "Folio", sort: "folio", render: (t) => t.folio },
          { label: "Fecha", sort: "fecha", render: (t) => t.date },
          { label: "Chofer", sort: "chofer", render: (t) => t.driver },
          { label: "Vehículo", sort: "vehiculo", render: (t) => t.vehicle },
          { label: "Salida", sort: "salida", render: (t) => t.departed },
          { label: "Entregados", render: (t) => t.delivered },
          { label: "Última entrega", render: (t) => t.last },
          { label: "Regreso", render: (t) => t.returned },
          { label: "Recorrido", render: (t) => t.distance, numeric: true },
          {
            label: "Estado",
            render: (t) => (
              <span className={`badge badge-soft badge-sm ${BADGES[t.status]}`}>
                {TRIP_STATUSES[t.status]}
              </span>
            ),
          },
        ]}
        rowHref={(t) => `/viajes/${t.id}`}
      />
    </Sheet>
  );
}
