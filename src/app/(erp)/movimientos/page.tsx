import { Plus } from "lucide-react";
import Link from "next/link";
import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { branchFilter } from "@/modules/admin";
import { countIncoming, DOCUMENT_TYPES, listDocuments, STATUSES } from "@/modules/inventory";
import { DataTable } from "@/ui/data-table";
import { Dropdown } from "@/ui/dropdown";
import { Related } from "@/ui/related";
import { Sheet } from "@/ui/sheet";

const BADGES = {
  DRAFT: "badge-ghost",
  SENT: "badge-warning",
  CONFIRMED: "badge-success",
  CANCELLED: "badge-error",
};

type Row = Awaited<ReturnType<typeof listDocuments>>["rows"][number];

export default async function StockDocumentsPage({ searchParams }: PageProps<"/movimientos">) {
  const ctx = await pageContext("stock.read");
  const params = await listParams(searchParams, ["tipo", "estado", "sucursal"]);
  const types = Object.entries(DOCUMENT_TYPES);
  const incoming = await countIncoming(ctx);
  const documents = await listDocuments(ctx, params);
  const several = ctx.company.branches.length > 1 || incoming > 0;
  return (
    <Sheet
      fill
      title="Movimientos"
      status={
        incoming > 0 && (
          <Related
            items={[
              {
                href: "/movimientos?estado=recibir",
                label: "Traspasos por recibir",
                count: incoming,
              },
            ]}
          />
        )
      }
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
            {types
              .filter(([, t]) => t.type !== "PREPARE" || can(ctx.permissions, "stock.confirm"))
              .map(([slug, { label }]) => (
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
              ...(several ? [{ value: "recibir", label: "Por recibir" }] : []),
              ...Object.entries(STATUSES)
                .filter(([value]) => several || value !== "SENT")
                .map(([value, label]) => ({ value, label })),
            ],
          },
          ...(await branchFilter(ctx, params.filters.sucursal)),
        ]}
        {...documents}
        columns={[
          { label: "Folio", sort: "folio", render: (d) => d.folio },
          { label: "Tipo", render: (d) => d.type },
          { label: "Fecha", sort: "fecha", render: (d) => d.date },
          { label: "Almacén", sort: "almacen", render: (d) => d.warehouse },
          { label: "Motivo", render: (d) => d.reason },
          ...(documents.rows.some((d) => d.arrived)
            ? [{ label: "Entregado sin recibir", render: (d: Row) => d.arrived }]
            : []),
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
