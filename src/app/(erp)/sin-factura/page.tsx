import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { listUnbilled } from "@/modules/invoicing";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function UnbilledPage({ searchParams }: PageProps<"/sin-factura">) {
  const ctx = await pageContext("supplierInvoice.read");
  const params = await listParams(searchParams);
  return (
    <Sheet fill title="Recibido sin factura">
      <DataTable
        path="/sin-factura"
        params={params}
        {...await listUnbilled(ctx, params)}
        columns={[
          { label: "Recepción", render: (r) => r.folio },
          { label: "Recibida", render: (r) => r.date },
          { label: "Proveedor", render: (r) => r.supplier },
          { label: "Compra", render: (r) => r.purchase },
          { label: "Referencia", render: (r) => r.reference },
          { label: "Con impuestos", render: (r) => r.total, numeric: true },
        ]}
        rowHref={
          can(ctx.permissions, "supplierInvoice.write")
            ? (r) => `/facturas-proveedor/nuevo?compra=${r.purchaseId}&recepcion=${r.id}`
            : undefined
        }
      />
    </Sheet>
  );
}
