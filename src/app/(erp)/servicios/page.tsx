import { pageContext } from "@/core/context";
import { SERVICE_TYPES } from "@/core/fleet";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { km, listServices, vehicleOptions } from "@/modules/fleet";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function ServicesPage({ searchParams }: PageProps<"/servicios">) {
  const ctx = await pageContext("fleet.read");
  const params = await listParams(searchParams, ["vehiculo", "tipo", "estado"]);
  const { vehiculo } = params.filters;
  return (
    <Sheet
      fill
      title="Servicios"
      action={
        can(ctx.permissions, "fleet.write") && {
          href: vehiculo ? `/servicios/nuevo?vehiculo=${vehiculo}` : "/servicios/nuevo",
          label: "Nuevo servicio",
        }
      }
    >
      <DataTable
        path="/servicios"
        params={params}
        dates
        filters={[
          {
            name: "vehiculo",
            label: "Vehículo",
            options: [
              { value: "", label: "Todos los vehículos" },
              ...(await vehicleOptions(ctx, "", true)),
            ],
          },
          {
            name: "tipo",
            label: "Tipo",
            options: [
              { value: "", label: "Todos los tipos" },
              ...Object.entries(SERVICE_TYPES).map(([value, label]) => ({ value, label })),
            ],
          },
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Vigentes" },
              { value: "anulados", label: "Anulados" },
            ],
          },
        ]}
        {...await listServices(ctx, params)}
        columns={[
          { label: "Fecha", sort: "fecha", render: (s) => s.date },
          { label: "Vehículo", sort: "vehiculo", render: (s) => s.vehicle },
          { label: "Tipo", render: (s) => s.type },
          { label: "Qué se hizo", render: (s) => s.description },
          { label: "Taller", render: (s) => s.supplier },
          { label: "Kilometraje", render: (s) => km(s.odometer), numeric: true },
          { label: "Costo", sort: "costo", render: (s) => s.cost, numeric: true },
        ]}
        rowHref={(s) => `/servicios/${s.id}`}
      />
    </Sheet>
  );
}
