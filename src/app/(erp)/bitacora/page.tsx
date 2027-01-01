import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { listVisits } from "@/modules/distribution";
import { driverOptions } from "@/modules/fleet";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function LogPage({ searchParams }: PageProps<"/bitacora">) {
  const ctx = await pageContext("delivery.read");
  const params = await listParams(searchParams, ["chofer", "resultado"]);
  const [visits, drivers] = await Promise.all([
    listVisits(ctx, params),
    driverOptions(ctx, "", true),
  ]);
  return (
    <Sheet fill title="Bitácora de choferes">
      <DataTable
        path="/bitacora"
        params={params}
        dates
        filters={[
          {
            name: "chofer",
            label: "Chofer",
            options: [{ value: "", label: "Todos los choferes" }, ...drivers],
          },
          {
            name: "resultado",
            label: "Resultado",
            options: [
              { value: "", label: "Todos los resultados" },
              { value: "entregados", label: "Entregados" },
              { value: "no-entregados", label: "No entregados" },
              { value: "pendientes", label: "En ruta" },
            ],
          },
        ]}
        {...visits}
        columns={[
          { label: "Chofer", render: (v) => v.driver },
          { label: "Viaje", render: (v) => v.trip },
          { label: "Vehículo", render: (v) => v.vehicle },
          { label: "Salida", render: (v) => v.departed },
          { label: "Pedido o traspaso", render: (v) => v.order },
          { label: "Cliente o sucursal", render: (v) => v.customer },
          {
            label: "Resultado",
            render: (v) =>
              v.delivered === null ? (
                <span className="badge badge-soft badge-sm badge-primary">En ruta</span>
              ) : v.delivered ? (
                <span className="badge badge-soft badge-sm badge-success">Entregado</span>
              ) : (
                <span className="badge badge-soft badge-sm badge-error">No entregado</span>
              ),
          },
          { label: "Hora", render: (v) => v.visited },
          { label: "Recibió o motivo", render: (v) => v.detail },
        ]}
        rowHref={(v) => `/viajes/${v.tripId}`}
      />
    </Sheet>
  );
}
