import { Plus } from "lucide-react";
import Link from "next/link";
import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { branchFilter } from "@/modules/admin";
import { DOCUMENT_TYPES, listDocuments, STATUSES } from "@/modules/inventory";
import { DataTable } from "@/ui/data-table";
import { Dropdown } from "@/ui/dropdown";
import { Sheet } from "@/ui/sheet";

const BADGES = { DRAFT: "badge-ghost", CONFIRMED: "badge-success", CANCELLED: "badge-error" };

export default async function StockDocumentsPage({ searchParams }: PageProps<"/movimientos">) {
  const ctx = await pageContext("stock.read");
  const params = await listParams(searchParams, ["tipo", "estado", "sucursal"]);
  const types = Object.entries(DOCUMENT_TYPES);
  return (
    <Sheet
      fill
      title="Movimientos"
      tools={
        can(ctx.permissions, "stock.write") && (
          <Dropdown
            end
            variant="btn-primary"
            label={
              <>
                <Plus size={16} aria-hidden="true" />
                Nuevo movimiento
              </>
            }
          >
            {types.map(([slug, { label }]) => (
              <Link
                key={slug}
                href={`/movimientos/nuevo?tipo=${slug}`}
                className="block rounded-field px-3 py-2 text-sm font-medium hover:bg-primary hover:text-primary-content"
              >
                {label}
              </Link>
            ))}
          </Dropdown>
        )
      }
    >
      <DataTable
        path="/movimientos"
        params={params}
        dates
        filters={[
          {
            name: "tipo",
            label: "Tipo",
            options: [
              { value: "", label: "Todos los tipos" },
              ...types.map(([value, { label }]) => ({ value, label })),
            ],
          },
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Todos los estados" },
              ...Object.entries(STATUSES).map(([value, label]) => ({ value, label })),
            ],
          },
          ...(await branchFilter(ctx, params.filters.sucursal)),
        ]}
        {...await listDocuments(ctx, params)}
        columns={[
          { label: "Folio", sort: "folio", render: (d) => d.folio },
          { label: "Tipo", render: (d) => d.type },
          { label: "Fecha", sort: "fecha", render: (d) => d.date },
          { label: "Almacén", sort: "almacen", render: (d) => d.warehouse },
          { label: "Motivo", render: (d) => d.reason },
          {
            label: "Estado",
            render: (d) => (
              <span className={`badge badge-soft badge-sm ${BADGES[d.status]}`}>
                {STATUSES[d.status]}
              </span>
            ),
          },
        ]}
        rowHref={(d) => `/movimientos/${d.id}`}
      />
    </Sheet>
  );
}
