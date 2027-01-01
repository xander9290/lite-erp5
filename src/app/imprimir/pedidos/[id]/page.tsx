import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getOrder } from "@/modules/distribution";
import { PrintDocument } from "@/ui/print-document";

export default async function PrintOrderPage({ params }: PageProps<"/imprimir/pedidos/[id]">) {
  const ctx = await pageContext("delivery.read");
  const order = await getOrder(ctx, (await params).id);
  if (!order) notFound();
  const located = order.usesLocations;
  return (
    <PrintDocument
      company={order.company}
      title="Hoja de surtido"
      folio={order.folio}
      date={order.date}
      facts={[
        ["Cliente", order.customer],
        ["Almacén", order.warehouse],
        ["Distribución", order.shipping],
        ["Entregar en", order.deliverTo],
      ]}
      columns={["Producto", ...(located ? ["Ubicación"] : []), "Lote o serie", "Cantidad"]}
      rows={order.lines.map((l) => [
        `${l.name} · ${l.sku}`,
        ...(located ? [l.location || "Sin ubicación"] : []),
        l.lotCode,
        l.quantity,
      ])}
      totals={[]}
      notes={order.notes}
    />
  );
}
