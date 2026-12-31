import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { Expiry, listVehicles, NextServiceText } from "@/modules/fleet";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function VehiclesPage({ searchParams }: PageProps<"/vehiculos">) {
  const ctx = await pageContext("fleet.read");
  const params = await listParams(searchParams, ["estado"]);
  return (
    <Sheet
      fill
      title="Vehículos"
      action={
        can(ctx.permissions, "fleet.write") && { href: "/vehiculos/nuevo", label: "Nuevo vehículo" }
      }
    >
      <DataTable
        path="/vehiculos"
        params={params}
        filters={[
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Activos" },
              { value: "archivados", label: "Archivados" },
            ],
          },
        ]}
        {...await listVehicles(ctx, params)}
        columns={[
          { label: "Nombre", sort: "nombre", render: (v) => v.name },
          { label: "Placas", sort: "placas", render: (v) => v.plates },
          {
            label: "Vehículo",
            render: (v) => [v.brand, v.model, v.year].filter(Boolean).join(" "),
          },
          { label: "Chofer habitual", sort: "chofer", render: (v) => v.driver?.name },
          { label: "Póliza", sort: "poliza", render: (v) => <Expiry date={v.policyExpiresAt} /> },
          { label: "Próximo servicio", render: (v) => <NextServiceText next={v.next} /> },
        ]}
        rowHref={(row) => `/vehiculos/${row.id}`}
      />
    </Sheet>
  );
}
