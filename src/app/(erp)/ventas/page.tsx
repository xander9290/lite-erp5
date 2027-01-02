import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { branchFilter } from "@/modules/admin";
import { listSales, SALE_STATUSES } from "@/modules/sales";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";
import { termsFilter } from "../balances";

const BADGES = { DRAFT: "badge-ghost", CONFIRMED: "badge-success", CANCELLED: "badge-error" };

export default async function SalesPage({ searchParams }: PageProps<"/ventas">) {
  const ctx = await pageContext("sale.read");
  const params = await listParams(searchParams, [
    "estado",
    "condicion",
    "cliente",
    "producto",
    "sucursal",
  ]);
  return (
    <Sheet
      fill
      title="Ventas"
      action={can(ctx.permissions, "sale.write") && { href: "/ventas/nuevo", label: "Nueva venta" }}
    >
      <DataTable
        path="/ventas"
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
              { value: "por-facturar", label: "Por facturar" },
              { value: "por-cobrar", label: "Por cobrar" },
              { value: "vencida", label: "Vencidas" },
              { value: "cancelada", label: "Canceladas" },
            ],
          },
          termsFilter,
          ...(await branchFilter(ctx, params.filters.sucursal)),
        ]}
        {...await listSales(ctx, params)}
        columns={[
          { label: "Folio", sort: "folio", render: (s) => s.folio },
          { label: "Fecha", sort: "fecha", render: (s) => s.date },
          { label: "Cliente", sort: "cliente", render: (s) => s.customer },
          { label: "Distribución", sort: "distribucion", render: (s) => s.shipping },
          { label: "Vendedor", sort: "vendedor", render: (s) => s.salesperson },
          { label: "Atendió", sort: "atendio", render: (s) => s.attendedBy },
          {
            label: "Estado",
            render: (s) => (
              <span className={`badge badge-soft badge-sm ${BADGES[s.status]}`}>
                {SALE_STATUSES[s.status]}
              </span>
            ),
          },
          {
            label: "Factura",
            render: (s) => (
              <span className={s.invoice?.alert ? "font-semibold text-warning" : ""}>
                {s.invoice?.label}
              </span>
            ),
          },
          { label: "Total", sort: "total", render: (s) => s.total, numeric: true },
          {
            label: "Saldo",
            sort: "saldo",
            numeric: true,
            render: (s) => (
              <span
                className={s.overdue ? "font-semibold text-error" : ""}
                title={s.overdue ? "Vencida" : undefined}
              >
                {s.balance}
              </span>
            ),
          },
        ]}
        rowHref={(s) => `/ventas/${s.id}`}
      />
    </Sheet>
  );
}
