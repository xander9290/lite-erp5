import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { hasRestaurant } from "@/core/restaurant";
import { STAGES } from "@/core/shipping";
import { branchFilter } from "@/modules/admin";
import { listOrders, shippingFilter } from "@/modules/distribution";
import { DataTable } from "@/ui/data-table";
import { Related } from "@/ui/related";
import { Sheet } from "@/ui/sheet";

const BADGES = {
  TO_PICK: "badge-warning",
  PICKED: "badge-info",
  CHECKED: "badge-secondary",
  ON_ROUTE: "badge-primary",
  DELIVERED: "badge-success",
};

export default async function OrdersPage({ searchParams }: PageProps<"/pedidos">) {
  const ctx = await pageContext("delivery.read");
  const params = await listParams(searchParams, ["etapa", "envio", "sucursal"]);
  const [orders, methods] = await Promise.all([listOrders(ctx, params), shippingFilter(ctx)]);
  return (
    <Sheet
      fill
      title="Pedidos"
      tools={
        can(ctx.permissions, "pos.order") &&
        (await hasRestaurant(ctx.companyId)) && (
          <Related items={[{ href: "/domicilios", label: "Domicilios" }]} />
        )
      }
    >
      <DataTable
        path="/pedidos"
        params={params}
        dates
        filters={[
          {
            name: "etapa",
            label: "Etapa",
            options: [
              { value: "", label: "Pendientes" },
              { value: "por-surtir", label: "Por surtir" },
              { value: "surtidos", label: "Surtidos" },
              { value: "revisados", label: "Revisados" },
              { value: "en-ruta", label: "En ruta" },
              { value: "entregados", label: "Entregados" },
              { value: "todos", label: "Todos" },
            ],
          },
          {
            name: "envio",
            label: "Distribución",
            options: [{ value: "", label: "Todas las formas de envío" }, ...methods],
          },
          ...(await branchFilter(ctx, params.filters.sucursal)),
        ]}
        {...orders}
        columns={[
          { label: "Folio", sort: "folio", render: (o) => o.folio },
          { label: "Fecha", sort: "fecha", render: (o) => o.date },
          { label: "Cliente", sort: "cliente", render: (o) => o.customer },
          { label: "Distribución", sort: "distribucion", render: (o) => o.shipping },
          { label: "Entregar en", render: (o) => o.deliverTo },
          { label: "Almacén", sort: "almacen", render: (o) => o.warehouse },
          {
            label: "Etapa",
            sort: "etapa",
            render: (o) => (
              <span className={`badge badge-soft badge-sm ${BADGES[o.stage]}`}>
                {STAGES[o.stage]}
              </span>
            ),
          },
          { label: "Factura", render: (o) => o.invoice?.label },
        ]}
        rowHref={(o) => `/pedidos/${o.id}`}
      />
    </Sheet>
  );
}
