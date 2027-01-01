import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { branchFilter } from "@/modules/admin";
import { listShifts, myShift } from "@/modules/pos";
import { DataTable } from "@/ui/data-table";
import { Related } from "@/ui/related";
import { Sheet } from "@/ui/sheet";

export default async function ShiftsPage({ searchParams }: PageProps<"/turnos">) {
  const ctx = await pageContext("pos.use");
  const params = await listParams(searchParams, ["estado", "sucursal"]);
  const mine = await myShift(ctx);
  return (
    <Sheet
      fill
      title="Turnos"
      action={!mine && { href: "/turnos/nuevo", label: "Abrir turno" }}
      tools={
        mine && (
          <Related items={[{ href: `/turnos/${mine.id}`, label: `Mi turno ${mine.folio}` }]} />
        )
      }
    >
      <DataTable
        path="/turnos"
        params={params}
        dates
        filters={[
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Todos" },
              { value: "abiertos", label: "Abiertos" },
              { value: "con-diferencia", label: "Con diferencia" },
            ],
          },
          ...(can(ctx.permissions, "pos.supervise")
            ? await branchFilter(ctx, params.filters.sucursal)
            : []),
        ]}
        {...await listShifts(ctx, params)}
        columns={[
          { label: "Folio", sort: "folio", render: (s) => s.folio },
          { label: "Caja", render: (s) => s.register },
          { label: "Cajero", render: (s) => s.cashier },
          { label: "Abierto", sort: "abierto", render: (s) => s.openedAt },
          {
            label: "Cerrado",
            render: (s) =>
              s.closedAt ?? (
                <span className="badge badge-soft badge-sm badge-success">Abierto</span>
              ),
          },
          { label: "Contado", render: (s) => s.counted, numeric: true },
          {
            label: "Diferencia",
            sort: "diferencia",
            numeric: true,
            render: (s) => (
              <span className={s.short ? "font-semibold text-error" : ""}>
                {s.difference}
                {s.lacksReason && " · falta el motivo"}
              </span>
            ),
          },
        ]}
        rowHref={(s) => `/turnos/${s.id}`}
      />
    </Sheet>
  );
}
