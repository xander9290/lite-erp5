import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { showDate } from "@/core/dates";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import {
  getProductLocations,
  getProductStock,
  listMoves,
  locationOptions,
  MinimumsForm,
} from "@/modules/inventory";
import { DataTable } from "@/ui/data-table";
import { Rows } from "@/ui/document-view";
import { Related } from "@/ui/related";
import { Sheet } from "@/ui/sheet";

export default async function ProductStockPage(props: PageProps<"/existencias/[id]">) {
  const ctx = await pageContext("stock.read");
  const { id } = await props.params;
  const stock = await getProductStock(ctx, id);
  if (!stock) notFound();
  const located = await getProductLocations(ctx, id);
  const params = await listParams(props.searchParams, ["almacen"]);
  const moves = await listMoves(ctx, id, params);
  const showCost = can(ctx.permissions, "stock.cost");
  const summary = [
    ["Existencia total", stock.total.quantity],
    ...(stock.total.reserved
      ? [
          ["Apartado", stock.total.reserved],
          ["Disponible", stock.total.available],
        ]
      : []),
    ...(stock.transit ? [["En tránsito", stock.transit]] : []),
    ...(showCost
      ? [
          ["Costo promedio", stock.cost],
          ["Valor", stock.value],
        ]
      : []),
  ];
  return (
    <Sheet
      below={
        <>
          {stock.tracked && (
            <Sheet title="Lotes y series en existencia">
              {stock.lots.length ? (
                <Rows
                  rows={stock.lots}
                  columns={[
                    { label: "Lote o serie", render: (l) => l.code },
                    { label: "Caducidad", render: (l) => showDate(l.expiresAt) },
                    { label: "Almacén", render: (l) => l.warehouse },
                    { label: "Existencia", render: (l) => l.quantity, numeric: true },
                    { label: "Apartado", render: (l) => l.reserved, numeric: true },
                    { label: "Disponible", render: (l) => l.available, numeric: true },
                  ]}
                />
              ) : (
                <p className="p-4 text-sm">Sin existencias.</p>
              )}
            </Sheet>
          )}
          <Sheet fill title="Historial de movimientos">
            <DataTable
              path={`/existencias/${id}`}
              params={params}
              dates
              filters={[
                {
                  name: "almacen",
                  label: "Almacén",
                  options: [
                    { value: "", label: "Todos los almacenes" },
                    ...stock.warehouses.map((w) => ({
                      value: w.id,
                      label: w.name,
                    })),
                  ],
                },
              ]}
              {...moves}
              columns={[
                { label: "Folio", render: (m) => m.folio },
                { label: "Fecha", render: (m) => m.date },
                { label: "Almacén", render: (m) => m.warehouse },
                ...(located
                  ? [
                      {
                        label: "Ubicación",
                        render: (m: (typeof moves.rows)[number]) => m.location,
                      },
                    ]
                  : []),
                ...(stock.tracked
                  ? [
                      {
                        label: "Lote o serie",
                        render: (m: (typeof moves.rows)[number]) => m.lot,
                      },
                    ]
                  : []),
                { label: "Cantidad", render: (m) => m.quantity, numeric: true },
                ...(showCost
                  ? [
                      {
                        label: "Costo unitario",
                        render: (m: (typeof moves.rows)[number]) => m.cost,
                        numeric: true,
                      },
                    ]
                  : []),
              ]}
              rowHref={(m) => m.canOpen && `/movimientos/${m.documentId}`}
            />
          </Sheet>
        </>
      }
      trail={[{ href: "/existencias", label: "Existencias" }]}
      title={stock.name}
      status={
        located &&
        can(ctx.permissions, "product.read") && (
          <Related
            items={[
              {
                href: `/productos/${id}/ubicaciones`,
                label: "Ubicaciones",
                count: located.rows.filter((r) => r.code).length,
              },
            ]}
          />
        )
      }
      action={
        can(ctx.permissions, "product.read") && {
          href: `/productos/${id}`,
          label: "Ver producto",
        }
      }
    >
      <dl className="flex flex-wrap gap-x-10 gap-y-2 border-b border-base-300 px-4 py-3">
        {summary.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs opacity-70">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <MinimumsForm
        productId={id}
        warehouses={stock.warehouses}
        locations={await locationOptions(ctx)}
        readOnly={!can(ctx.permissions, "stock.write")}
      />
    </Sheet>
  );
}
