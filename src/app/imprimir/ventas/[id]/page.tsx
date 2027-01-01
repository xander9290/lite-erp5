import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getSale, SALE_STATUSES } from "@/modules/sales";
import { PrintDocument } from "@/ui/print-document";

export default async function PrintSalePage({ params }: PageProps<"/imprimir/ventas/[id]">) {
  const ctx = await pageContext("sale.read");
  const sale = await getSale(ctx, (await params).id);
  if (!sale) notFound();
  return (
    <PrintDocument
      company={sale.company}
      title={sale.status === "DRAFT" ? "Cotización" : "Venta"}
      folio={sale.folio}
      date={sale.date}
      alert={sale.status === "CANCELLED" && SALE_STATUSES.CANCELLED}
      facts={[
        ["Sucursal", sale.branch.address && `${sale.branch.name}, ${sale.branch.address}`],
        ["Cliente", sale.customer],
        ["RFC", sale.customerTaxId],
        ["Vendedor", sale.salesperson],
        ["Atendió", sale.attendedBy],
        ["Vence", sale.dueDate],
        ["Distribución", sale.shipping],
        ["Entregar en", sale.deliverTo],
      ]}
      columns={["Producto", "Cantidad", "Precio", "Desc.", "Importe"]}
      rows={sale.lines.map((l) => [
        [l.name, l.detail, l.lotCode].filter(Boolean).join(" · "),
        l.quantity,
        l.unitPrice,
        l.discount,
        l.subtotal,
      ])}
      totals={[
        { name: "Subtotal", amount: sale.subtotal },
        ...sale.taxes,
        { name: "Total", amount: sale.total },
      ]}
      notes={sale.notes}
    />
  );
}
