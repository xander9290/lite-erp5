import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { branchFilter } from "@/modules/admin";
import { listRegisters } from "@/modules/pos";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function RegistersPage({ searchParams }: PageProps<"/cajas">) {
  const ctx = await pageContext("pos.supervise");
  const params = await listParams(searchParams, ["estado", "sucursal"]);
  return (
    <Sheet fill title="Cajas" action={{ href: "/cajas/nuevo", label: "Nueva caja" }}>
      <DataTable
        path="/cajas"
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
          ...(await branchFilter(ctx, params.filters.sucursal)),
        ]}
        {...await listRegisters(ctx, params)}
        columns={[
          { label: "Nombre", render: (r) => r.name },
          { label: "Modo", render: (r) => r.mode },
          { label: "Almacén", render: (r) => r.warehouse },
          { label: "Sucursal", render: (r) => r.branch },
          { label: "Turno abierto", render: (r) => r.cashier },
        ]}
        rowHref={(r) => `/cajas/${r.id}`}
      />
    </Sheet>
  );
}
