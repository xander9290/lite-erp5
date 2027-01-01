import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { listLocations, warehouseOptions } from "@/modules/inventory";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function LocationsPage({ searchParams }: PageProps<"/ubicaciones">) {
  const ctx = await pageContext("warehouse.read");
  const params = await listParams(searchParams, ["almacen", "estado"]);
  const { almacen } = params.filters;
  return (
    <Sheet
      fill
      title="Ubicaciones"
      action={
        can(ctx.permissions, "warehouse.write") && {
          href: "/ubicaciones/nueva",
          label: "Nueva ubicación",
        }
      }
    >
      <DataTable
        path="/ubicaciones"
        params={params}
        filters={[
          {
            name: "almacen",
            label: "Almacén",
            options: [
              { value: "", label: "Todos los almacenes" },
              ...(await warehouseOptions(ctx, { usesLocations: true, current: [almacen] })),
            ],
          },
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Activas" },
              { value: "archivadas", label: "Archivadas" },
            ],
          },
        ]}
        {...await listLocations(ctx, params)}
        columns={[
          { label: "Código", render: (l) => l.code },
          { label: "Descripción", render: (l) => l.description },
          { label: "Almacén", render: (l) => l.warehouse.name },
        ]}
        rowHref={(l) => `/ubicaciones/${l.id}`}
      />
    </Sheet>
  );
}
