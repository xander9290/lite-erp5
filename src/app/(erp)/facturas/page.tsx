import { can } from "@/core/permissions";
import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { listSaleInvoices, SALE_INVOICE_KINDS, SALE_INVOICE_STATUSES } from "@/modules/invoicing";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

const BADGES = {
  PENDING: "badge-warning",
  REJECTED: "badge-error",
  STAMPED: "badge-success",
  CANCELLING: "badge-warning",
  CANCELLED: "badge-ghost",
};

export default async function SaleInvoicesPage({ searchParams }: PageProps<"/facturas">) {
  const ctx = await pageContext("saleInvoice.read");
  const params = await listParams(searchParams, ["estado", "tipo"]);
  return (
    <Sheet
      fill
      title="Facturas de venta"
      action={
        can(ctx.permissions, "sale.stamp") && {
          href: "/facturas/global",
          label: "Factura global",
        }
      }
    >
      <DataTable
        path="/facturas"
        params={params}
        dates
        filters={[
          {
            name: "tipo",
            label: "Tipo",
            options: [
              { value: "", label: "Todos los tipos" },
              { value: "factura", label: "Facturas" },
              { value: "complemento", label: "Complementos de pago" },
              { value: "nota", label: "Notas de crédito" },
              { value: "global", label: "Globales" },
            ],
          },
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Todos los estados" },
              { value: "timbrada", label: "Timbradas" },
              { value: "pendiente", label: "Por consultar" },
              { value: "rechazada", label: "Rechazadas" },
              { value: "cancelada", label: "Canceladas" },
            ],
          },
        ]}
        {...await listSaleInvoices(ctx, params)}
        columns={[
          { label: "Folio", sort: "folio", render: (i) => i.folio },
          { label: "Tipo", render: (i) => SALE_INVOICE_KINDS[i.kind] },
          { label: "Método de pago", render: (i) => i.method },
          { label: "Fecha", sort: "fecha", render: (i) => i.date },
          { label: "Venta o cobro", render: (i) => i.origin },
          { label: "Cliente", sort: "cliente", render: (i) => i.customer },
          { label: "RFC", render: (i) => i.taxId },
          {
            label: "Estado",
            render: (i) => (
              <span className={`badge badge-soft badge-sm ${BADGES[i.status]}`}>
                {SALE_INVOICE_STATUSES[i.status]}
              </span>
            ),
          },
          { label: "Total", sort: "total", render: (i) => i.total, numeric: true },
        ]}
        rowHref={(i) => `/facturas/${i.id}`}
      />
    </Sheet>
  );
}
