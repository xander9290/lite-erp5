import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { listBranches } from "@/modules/admin";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function BranchesPage({ searchParams }: PageProps<"/sucursales">) {
  const ctx = await pageContext("company.write");
  const params = await listParams(searchParams, ["estado"]);
  return (
    <Sheet fill title="Sucursales" action={{ href: "/sucursales/nuevo", label: "Nueva sucursal" }}>
      <DataTable
        path="/sucursales"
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
        {...await listBranches(ctx, params)}
        columns={[
          { label: "Nombre", render: (b) => b.name },
          { label: "Código", render: (b) => b.code },
          {
            label: "Almacenes",
            render: (b) => b.warehouses.map((w) => w.name).join(", ") || "Sin almacén",
          },
          { label: "Dirección", render: (b) => b.address },
          { label: "Código postal", render: (b) => b.zip },
        ]}
        rowHref={(b) => `/sucursales/${b.id}`}
      />
    </Sheet>
  );
}
