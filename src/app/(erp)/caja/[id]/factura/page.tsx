import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { StampSheet } from "@/modules/invoicing";
import { getTicket } from "@/modules/sales";

export default async function TicketInvoicePage({ params }: PageProps<"/caja/[id]/factura">) {
  const ctx = await pageContext("pos.use");
  const { id } = await params;
  const sale = await getTicket(ctx, id);
  if (!sale) notFound();
  return (
    <StampSheet
      target={{ kind: "SALE", saleId: id, replacesId: null }}
      counter={[
        { href: "/caja", label: "Vender" },
        { href: `/caja/${id}`, label: sale.folio },
      ]}
    />
  );
}
