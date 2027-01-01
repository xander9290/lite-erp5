import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { PICK_STEPS } from "@/core/shipping";
import { listWarehouses } from "@/modules/inventory";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function WarehousesPage({ searchParams }: PageProps<"/almacenes">) {
  const ctx = await pageContext("warehouse.read");
  const params = await listParams(searchParams, ["estado"]);
  return (
    <Sheet
      fill
      title="Almacenes"
      action={
        can(ctx.permissions, "warehouse.write") && {
          href: "/almacenes/nuevo",
          label: "Nuevo almacén",
        }
      }
    >
      <DataTable
        path="/almacenes"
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
        {...await listWarehouses(ctx, params)}
        columns={[
          { label: "Nombre", render: (w) => w.name },
          { label: "Sucursal", render: (w) => w.branch.name },
          {
            label: "Surtido",
            render: (w) => PICK_STEPS[w.pickSteps as keyof typeof PICK_STEPS],
          },
          {
            label: "Existencias negativas",
            render: (w) => (w.allowNegative ? "Permitidas" : "No permitidas"),
          },
        ]}
        rowHref={(w) => `/almacenes/${w.id}`}
      />
    </Sheet>
  );
}
