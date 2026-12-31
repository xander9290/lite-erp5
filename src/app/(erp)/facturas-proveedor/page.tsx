import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { INVOICE_STATUSES, listInvoices } from "@/modules/invoicing";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

const BADGES = { DRAFT: "badge-ghost", CONFIRMED: "badge-success", CANCELLED: "badge-error" };

export default async function SupplierInvoicesPage({
  searchParams,
}: PageProps<"/facturas-proveedor">) {
  const ctx = await pageContext("supplierInvoice.read");
  const params = await listParams(searchParams, ["estado", "proveedor", "compra"]);
  return (
    <Sheet
      fill
      title="Facturas de proveedor"
      action={
        can(ctx.permissions, "supplierInvoice.write") && {
          href: "/sin-factura",
          label: "Nueva factura",
        }
      }
    >
      <DataTable
        path="/facturas-proveedor"
        params={params}
        dates
        filters={[
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Todas" },
              { value: "borrador", label: "Borradores" },
              { value: "confirmada", label: "Confirmadas" },
              { value: "vencida", label: "Vencidas" },
              { value: "a-favor", label: "Con saldo a favor" },
              { value: "cancelada", label: "Canceladas" },
            ],
          },
        ]}
        {...await listInvoices(ctx, params)}
        columns={[
          { label: "Folio", sort: "folio", render: (i) => i.folio },
          { label: "Folio del proveedor", sort: "referencia", render: (i) => i.reference },
          { label: "Fecha", sort: "fecha", render: (i) => i.date },
          { label: "Proveedor", sort: "proveedor", render: (i) => i.supplier },
          { label: "Compra", render: (i) => i.purchase },
          {
            label: "Estado",
            render: (i) => (
              <span className={`badge badge-soft badge-sm ${BADGES[i.status]}`}>
                {INVOICE_STATUSES[i.status]}
              </span>
            ),
          },
          { label: "Total", sort: "total", render: (i) => i.total, numeric: true },
          {
            label: "Saldo",
            sort: "saldo",
            numeric: true,
            render: (i) => (
              <span
                className={i.overdue ? "font-semibold text-error" : ""}
                title={i.overdue ? "Vencida" : undefined}
              >
                {i.balance}
              </span>
            ),
          },
        ]}
        rowHref={(i) => `/facturas-proveedor/${i.id}`}
      />
    </Sheet>
  );
}
