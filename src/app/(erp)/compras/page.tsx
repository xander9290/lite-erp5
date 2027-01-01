import Link from "next/link";
import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { branchFilter } from "@/modules/admin";
import { warehouseOptions } from "@/modules/inventory";
import { listPurchases, PURCHASE_STATUSES } from "@/modules/purchases";
import { DataTable } from "@/ui/data-table";
import { Dropdown } from "@/ui/dropdown";
import { Sheet } from "@/ui/sheet";

const BADGES = { DRAFT: "badge-ghost", CONFIRMED: "badge-success", CANCELLED: "badge-error" };

export default async function PurchasesPage({ searchParams }: PageProps<"/compras">) {
  const ctx = await pageContext("purchase.read");
  const params = await listParams(searchParams, ["estado", "proveedor", "producto", "sucursal"]);
  const canWrite = can(ctx.permissions, "purchase.write");
  const purchases = await listPurchases(ctx, params);
  return (
    <Sheet
      fill
      title="Compras"
      action={canWrite && { href: "/compras/nuevo", label: "Nueva compra" }}
      tools={
        canWrite && (
          <Dropdown end variant="btn-secondary" label="Sugerir por mínimos">
            {(await warehouseOptions(ctx, ctx)).map((w) => (
              <Link
                key={w.value}
                href={`/compras/nuevo?faltantes=${w.value}`}
                className="block rounded-field px-3 py-2 text-sm font-medium hover:bg-primary hover:text-primary-content"
              >
                {w.label}
              </Link>
            ))}
          </Dropdown>
        )
      }
    >
      <DataTable
        path="/compras"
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
              { value: "por-recibir", label: "Por recibir" },
              { value: "atrasada", label: "Atrasadas" },
              { value: "cancelada", label: "Canceladas" },
            ],
          },
          ...(await branchFilter(ctx, params.filters.sucursal)),
        ]}
        {...purchases}
        columns={[
          { label: "Folio", sort: "folio", render: (p) => p.folio },
          { label: "Fecha", sort: "fecha", render: (p) => p.date },
          { label: "Proveedor", sort: "proveedor", render: (p) => p.supplier },
          { label: "Comprador", sort: "comprador", render: (p) => p.buyer },
          {
            label: "Se espera",
            sort: "espera",
            render: (p) => (
              <span
                className={p.late ? "font-semibold text-error" : ""}
                title={p.late ? "Atrasada" : undefined}
              >
                {p.expectedDate}
              </span>
            ),
          },
          {
            label: "Estado",
            render: (p) => (
              <span className={`badge badge-soft badge-sm ${BADGES[p.status]}`}>
                {PURCHASE_STATUSES[p.status]}
              </span>
            ),
          },
          { label: "Recepción", render: (p) => p.reception },
          { label: "Total", sort: "total", render: (p) => p.total, numeric: true },
        ]}
        rowHref={(p) => `/compras/${p.id}`}
      />
    </Sheet>
  );
}
