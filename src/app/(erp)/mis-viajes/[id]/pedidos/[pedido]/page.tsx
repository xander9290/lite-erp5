import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { hasStorage } from "@/core/cloudinary";
import { getTrip, VisitForm } from "@/modules/distribution";
import { Screen } from "../../../screen";

export default async function MyVisitPage({
  params,
}: PageProps<"/mis-viajes/[id]/pedidos/[pedido]">) {
  const ctx = await pageContext("delivery.drive");
  const { id, pedido } = await params;
  const trip = await getTrip(ctx, id, true);
  const stop = trip?.stops.find((s) => s.cargoId === pedido);
  if (trip?.status !== "ON_ROUTE" || stop?.delivered !== null) notFound();
  return (
    <Screen
      title={`Entrega de ${stop.folio}`}
      back={{ href: `/mis-viajes/${id}`, label: trip.folio }}
    >
      <div className="surface p-4">
        <VisitForm
          mine
          images={hasStorage()}
          tripId={id}
          cargoId={pedido}
          customer={stop.customer}
          isTransfer={stop.isTransfer}
        />
      </div>
    </Screen>
  );
}
