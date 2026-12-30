import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getPurchase, PURCHASE_STATUSES } from "@/modules/purchases";
import { PrintDocument } from "@/ui/print-document";

export default async function PrintPurchasePage({ params }: PageProps<"/imprimir/compras/[id]">) {
  const ctx = await pageContext("purchase.read");
  const purchase = await getPurchase(ctx, (await params).id);
  if (!purchase) notFound();
  const { showCosts, status } = purchase;
  return (
    <PrintDocument
      company={purchase.company}
      title="Orden de compra"
      folio={purchase.folio}
      date={purchase.date}
      alert={status !== "CONFIRMED" && PURCHASE_STATUSES[status]}
      facts={[
        ["Proveedor", purchase.supplier],
        ["RFC", purchase.supplierTaxId],
        ["Comprador", purchase.buyer],
        ["Entregar en", purchase.warehouse],
        ["Se espera", purchase.expectedDate],
      ]}
      columns={["Producto", "Cantidad", ...(showCosts ? ["Costo", "Desc.", "Importe"] : [])]}
      rows={purchase.lines.map((l) => [
        `${l.name} · ${l.sku}`,
        l.equals ? `${l.quantity} (${l.equals})` : l.quantity,
        ...(showCosts ? [l.unitCost, l.discount, l.subtotal] : []),
      ])}
      totals={purchase.totals}
      notes={purchase.notes}
    />
  );
}
