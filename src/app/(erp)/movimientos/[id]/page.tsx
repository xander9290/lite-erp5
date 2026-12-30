import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import {
  DocumentForm,
  getDocument,
  STATUSES,
  typeInfo,
  usesLots,
  warehouseOptions,
} from "@/modules/inventory";
import { Sheet } from "@/ui/sheet";

export default async function StockDocumentPage({ params }: PageProps<"/movimientos/[id]">) {
  const ctx = await pageContext("stock.read");
  const { id } = await params;
  const document = await getDocument(ctx, id);
  if (!document) notFound();
  const { folio, status, automatic, values, moves } = document;
  const canWrite = can(ctx.permissions, "stock.write");
  const canConfirm = can(ctx.permissions, "stock.confirm");
  const showCost = can(ctx.permissions, "stock.cost");
  const isDraft = status === "DRAFT";
  const hasLots = moves.some((m) => m.lot);
  return (
    <>
      <Sheet
        trail={[{ href: "/movimientos", label: "Movimientos" }]}
        title={`${typeInfo(values.type).label} ${folio} · ${STATUSES[status]}`}
      >
        <DocumentForm
          key={status}
          type={values.type}
          document={{ id, values }}
          warehouses={await warehouseOptions(ctx, [values.warehouseId, values.toWarehouseId])}
          lots={await usesLots(ctx)}
          canCost={showCost}
          readOnly={!isDraft || !canWrite}
          canConfirm={isDraft && canConfirm}
          canCancel={isDraft ? canWrite : !automatic && status === "CONFIRMED" && canConfirm}
        />
      </Sheet>
      {!isDraft && moves.length > 0 && (
        <Sheet title="Lo que se registró">
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <thead>
                <tr>
                  <th className="px-4 py-3">Producto</th>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3">Almacén</th>
                  {hasLots && <th className="px-4 py-3">Lote o serie</th>}
                  <th className="px-4 py-3 text-right">Cantidad</th>
                  {showCost && <th className="px-4 py-3 text-right">Costo unitario</th>}
                </tr>
              </thead>
              <tbody>
                {moves.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4">{m.product}</td>
                    <td className="px-4">{m.date}</td>
                    <td className="px-4">{m.warehouse}</td>
                    {hasLots && <td className="px-4">{m.lot}</td>}
                    <td className="px-4 text-right tabular-nums">{m.quantity}</td>
                    {showCost && <td className="px-4 text-right tabular-nums">{m.cost}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Sheet>
      )}
    </>
  );
}
