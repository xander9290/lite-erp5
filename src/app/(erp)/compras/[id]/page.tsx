import Link from "next/link";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { can } from "@/core/permissions";
import { memberOptions, myMembershipId } from "@/modules/admin";
import { warehouseOptions } from "@/modules/inventory";
import {
  AnnulReceiptButton,
  getPurchase,
  getPurchaseValues,
  PURCHASE_STATUSES,
  PurchaseActions,
  PurchaseForm,
  purchaseProducts,
} from "@/modules/purchases";
import { Sheet, SheetActions } from "@/ui/sheet";

const trail = [{ href: "/compras", label: "Compras" }];

export default async function PurchasePage({ params }: PageProps<"/compras/[id]">) {
  const ctx = await pageContext("purchase.read");
  const { id } = await params;
  const purchase = await getPurchase(ctx, id);
  if (!purchase) notFound();
  const title = `${purchase.folio} · ${PURCHASE_STATUSES[purchase.status]}`;
  const canWrite = can(ctx.permissions, "purchase.write");
  const canConfirm = can(ctx.permissions, "purchase.confirm");

  if (purchase.status === "DRAFT" && canWrite) {
    const values = (await getPurchaseValues(ctx, id))!;
    return (
      <Sheet trail={trail} title={title}>
        <PurchaseForm
          purchase={{ id, values }}
          products={await purchaseProducts(
            ctx,
            values.lines.map((l) => l.productId),
            values.supplierId,
          )}
          warehouses={await warehouseOptions(ctx, [values.warehouseId])}
          members={await memberOptions(ctx, values.buyerId)}
          me={await myMembershipId(ctx)}
          today={today()}
          canConfirm={canConfirm}
        />
      </Sheet>
    );
  }

  const isConfirmed = purchase.status === "CONFIRMED";
  const canReceive = isConfirmed && can(ctx.permissions, "purchase.receive");
  const canOpenStock = can(ctx.permissions, "stock.read");
  const { showCosts } = purchase;
  const facts = [
    ["Proveedor", purchase.supplier],
    ["RFC", purchase.supplierTaxId],
    ["Comprador", purchase.buyer],
    ["Almacén", purchase.warehouse],
    ["Fecha", purchase.date],
    ["Se espera", purchase.expectedDate && `${purchase.expectedDate}${purchase.late ? " (atrasada)" : ""}`],
    ["Recepción", isConfirmed && (purchase.pending ? "Pendiente" : purchase.closed ? "Cerrada" : "Completa")],
    ["Recibido sin impuestos", isConfirmed && purchase.receivedValue],
    ["Notas", purchase.notes],
  ].filter(([, value]) => value);
  const folio = (row: { folio: string; stockDocumentId: string | null }) =>
    canOpenStock && row.stockDocumentId ? (
      <Link href={`/movimientos/${row.stockDocumentId}`} className="hover:text-primary hover:underline">
        {row.folio}
      </Link>
    ) : (
      row.folio
    );
  return (
    <>
      <Sheet trail={trail} title={title}>
        <SheetActions>
          {canReceive && purchase.pending && (
            <Link href={`/compras/${id}/recepcion`} className="btn btn-primary btn-sm">
              Recibir
            </Link>
          )}
          {canReceive && purchase.returnable.length > 0 && (
            <Link href={`/compras/${id}/devolucion`} className="btn btn-secondary btn-sm">
              Devolver
            </Link>
          )}
          <PurchaseActions
            id={id}
            canConfirm={purchase.status === "DRAFT" && canConfirm}
            canClose={purchase.pending && canConfirm}
            canReopen={isConfirmed && purchase.closed && canConfirm}
            canCancel={isConfirmed && canConfirm}
          />
        </SheetActions>
        <dl className="grid gap-x-8 gap-y-3 border-b border-base-300 px-4 py-3 sm:grid-cols-3 lg:grid-cols-5">
          {facts.map(([label, value]) => (
            <div key={String(label)}>
              <dt className="text-xs opacity-70">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="overflow-x-auto">
          <table className="table table-sm">
            <thead>
              <tr>
                <th className="px-4 py-3">Producto</th>
                <th className="px-4 py-3 text-right">Pedido</th>
                <th className="px-4 py-3 text-right">Recibido</th>
                {showCosts && (
                  <>
                    <th className="px-4 py-3 text-right">Costo</th>
                    <th className="px-4 py-3 text-right">Desc.</th>
                    <th className="px-4 py-3 text-right">Importe</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {purchase.lines.map((l) => (
                <tr key={l.id}>
                  <td className="px-4">
                    {l.name} · {l.sku}
                  </td>
                  <td className="px-4 text-right tabular-nums">
                    {l.quantity}
                    {l.equals && ` (${l.equals})`}
                  </td>
                  <td className="px-4 text-right tabular-nums">{l.received}</td>
                  {showCosts && (
                    <>
                      <td className="px-4 text-right tabular-nums">{l.unitCost}</td>
                      <td className="px-4 text-right tabular-nums">{l.discount}</td>
                      <td className="px-4 text-right tabular-nums">{l.subtotal}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="ml-auto grid grid-cols-2 gap-x-8 gap-y-1 px-4 py-3 text-sm tabular-nums">
          {purchase.totals.map((t) => (
            <div key={t.name} className="contents last:font-semibold">
              <dt>{t.name}</dt>
              <dd className="text-right">{t.amount}</dd>
            </div>
          ))}
        </dl>
      </Sheet>
      {purchase.receipts.length > 0 && (
        <Sheet title="Recepciones">
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <tbody>
                {purchase.receipts.map((r) => (
                  <tr key={r.id} className={r.cancelled ? "opacity-60" : ""}>
                    <td className="px-4">{folio(r)}</td>
                    <td className="px-4">{r.date}</td>
                    <td className="px-4">Recibió {r.receivedBy}</td>
                    <td className="px-4">{r.warehouse}</td>
                    <td className="px-4">{r.reference && `Factura ${r.reference}`}</td>
                    <td className="px-4 text-right">
                      {r.cancelled
                        ? "Anulada"
                        : canReceive && <AnnulReceiptButton id={r.id} kind="receipt" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Sheet>
      )}
      {purchase.returns.length > 0 && (
        <Sheet title="Devoluciones al proveedor">
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <tbody>
                {purchase.returns.map((r) => (
                  <tr key={r.id} className={r.cancelled ? "opacity-60" : ""}>
                    <td className="px-4">{folio(r)}</td>
                    <td className="px-4">{r.date}</td>
                    <td className="px-4">{r.reason}</td>
                    <td className="px-4">{r.warehouse}</td>
                    <td className="px-4 text-right">
                      {r.cancelled
                        ? "Anulada"
                        : canReceive && <AnnulReceiptButton id={r.id} kind="return" />}
                    </td>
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
