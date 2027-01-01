import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { listBridges } from "@/modules/devices";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function BridgesPage({ searchParams }: PageProps<"/puentes">) {
  const ctx = await pageContext("pos.supervise");
  const params = await listParams(searchParams, ["estado"]);
  return (
    <Sheet fill title="Puentes" action={{ href: "/puentes/nuevo", label: "Nuevo puente" }}>
      <DataTable
        path="/puentes"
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
        {...await listBridges(ctx, params)}
        columns={[
          { label: "Nombre", render: (b) => b.name },
          { label: "Equipos", render: (b) => b.devices },
          { label: "Conexión", render: (b) => b.status },
        ]}
        rowHref={(b) => `/puentes/${b.id}`}
      />
    </Sheet>
  );
}
