import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { listPending } from "@/modules/sales";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function PendingSalesPage({ searchParams }: PageProps<"/caja/pendientes">) {
  const ctx = await pageContext("pos.use");
  const params = await listParams(searchParams, []);
  return (
    <Sheet fill trail={[{ href: "/caja", label: "Vender" }]} title="Ventas pendientes">
      <DataTable
        path="/caja/pendientes"
        params={params}
        {...await listPending(ctx, params)}
        columns={[
          { label: "Folio", render: (s) => s.folio },
          { label: "Guardada", render: (s) => s.savedAt },
          { label: "Cliente", render: (s) => s.customer },
          { label: "Cajero", render: (s) => s.cashier },
          { label: "Productos", render: (s) => s.products, numeric: true },
          { label: "Total", render: (s) => s.total, numeric: true },
        ]}
        rowHref={(s) => `/caja/${s.id}`}
      />
    </Sheet>
  );
}
