import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { getProductStock, listMoves, MinimumsForm } from "@/modules/inventory";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function ProductStockPage(props: PageProps<"/existencias/[id]">) {
  const ctx = await pageContext("stock.read");
  const { id } = await props.params;
  const stock = await getProductStock(ctx, id);
  if (!stock) notFound();
  const params = await listParams(props.searchParams, ["almacen"]);
  const moves = await listMoves(ctx, id, params);
  const showCost = can(ctx.permissions, "stock.cost");
  const summary = [
    ["Existencia total", stock.total],
    ...(showCost ? [["Costo promedio", stock.cost], ["Valor", stock.value]] : []),
  ];
  return (
    <>
      <Sheet
        trail={[{ href: "/existencias", label: "Existencias" }]}
        title={stock.name}
        action={
          can(ctx.permissions, "product.read") && { href: `/productos/${id}`, label: "Ver producto" }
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
          readOnly={!can(ctx.permissions, "stock.write")}
        />
      </Sheet>
      {stock.tracked && (
        <Sheet title="Lotes y series en existencia">
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <thead>
                <tr>
                  <th className="px-4 py-3">Lote o serie</th>
                  <th className="px-4 py-3">Caducidad</th>
                  <th className="px-4 py-3">Almacén</th>
                  <th className="px-4 py-3 text-right">Existencia</th>
                </tr>
              </thead>
              <tbody>
                {stock.lots.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4">{l.code}</td>
                    <td className="px-4 tabular-nums">{l.expiresAt}</td>
                    <td className="px-4">{l.warehouse}</td>
                    <td className="px-4 text-right tabular-nums">{l.quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!stock.lots.length && <p className="p-4 text-sm">Sin existencias.</p>}
          </div>
        </Sheet>
      )}
      <Sheet fill title="Historial de movimientos">
        <DataTable
          path={`/existencias/${id}`}
          params={params}
          filters={[
            {
              name: "almacen",
              label: "Almacén",
              options: [
                { value: "", label: "Todos los almacenes" },
                ...stock.warehouses.map((w) => ({ value: w.id, label: w.name })),
              ],
            },
          ]}
          {...moves}
          columns={[
            { label: "Folio", render: (m) => m.folio },
            { label: "Fecha", render: (m) => m.date },
            { label: "Almacén", render: (m) => m.warehouse },
            ...(stock.tracked
              ? [{ label: "Lote o serie", render: (m: (typeof moves.rows)[number]) => m.lot }]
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
          rowHref={(m) => `/movimientos/${m.documentId}`}
        />
      </Sheet>
    </>
  );
}
