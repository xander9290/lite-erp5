import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { listTables } from "@/modules/pos";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function TablesPage({ searchParams }: PageProps<"/mesas">) {
  const ctx = await pageContext("pos.supervise");
  const params = await listParams(searchParams, ["estado"]);
  return (
    <Sheet fill title="Mesas" action={{ href: "/mesas/nuevo", label: "Nueva mesa" }}>
      <DataTable
        path="/mesas"
        params={params}
        filters={[
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Activas" },
              { value: "archivadas", label: "Archivadas" },
            ],
          },
        ]}
        {...await listTables(ctx, params)}
        columns={[
          { label: "Nombre", render: (t) => t.name },
          { label: "Zona", render: (t) => t.zone },
          { label: "Orden", render: (t) => t.position, numeric: true },
        ]}
        rowHref={(t) => `/mesas/${t.id}`}
      />
    </Sheet>
  );
}
