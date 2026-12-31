import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getTrip, VisitForm } from "@/modules/distribution";
import { Facts } from "@/ui/document-view";
import { Sheet } from "@/ui/sheet";

export default async function VisitPage({ params }: PageProps<"/viajes/[id]/pedidos/[pedido]">) {
  const ctx = await pageContext("delivery.write");
  const { id, pedido } = await params;
  const trip = await getTrip(ctx, id);
  const stop = trip?.stops.find((s) => s.saleId === pedido);
  if (trip?.status !== "ON_ROUTE" || stop?.delivered !== null) notFound();
  return (
    <Sheet
      trail={[
        { href: "/viajes", label: "Viajes" },
        { href: `/viajes/${id}`, label: trip.folio },
      ]}
      title={`Entrega de ${stop.folio}`}
    >
      <Facts
        items={[
          ["Cliente", stop.customer],
          ["Entregar en", stop.deliverTo],
          ["Teléfono", stop.phone],
        ]}
        notes={stop.notes}
      />
      <VisitForm tripId={id} saleId={pedido} customer={stop.customer} />
    </Sheet>
  );
}
