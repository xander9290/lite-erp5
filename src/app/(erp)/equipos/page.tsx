import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { countWaiting, listDevices } from "@/modules/devices";
import { DataTable } from "@/ui/data-table";
import { Related } from "@/ui/related";
import { Sheet } from "@/ui/sheet";

export default async function DevicesPage({ searchParams }: PageProps<"/equipos">) {
  const ctx = await pageContext("pos.supervise");
  const params = await listParams(searchParams, ["estado"]);
  return (
    <Sheet
      fill
      title="Impresoras y básculas"
      action={{ href: "/equipos/nuevo", label: "Nuevo equipo" }}
      tools={
        <Related
          items={[{ href: "/impresiones", label: "Sin imprimir", count: await countWaiting(ctx) }]}
        />
      }
    >
      <DataTable
        path="/equipos"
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
        {...await listDevices(ctx, params)}
        columns={[
          { label: "Nombre", render: (d) => d.name },
          { label: "Tipo", render: (d) => d.type },
          { label: "Dirección", render: (d) => d.address },
          { label: "Se usa en", render: (d) => d.uses },
          { label: "Puente", render: (d) => d.bridge },
          { label: "Conexión", render: (d) => d.status },
        ]}
        rowHref={(d) => `/equipos/${d.id}`}
      />
    </Sheet>
  );
}
