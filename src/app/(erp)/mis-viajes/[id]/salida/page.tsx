import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getTrip, OdometerForm } from "@/modules/distribution";
import { Screen } from "../../screen";

export default async function MyDeparturePage({ params }: PageProps<"/mis-viajes/[id]/salida">) {
  const ctx = await pageContext("delivery.drive");
  const { id } = await params;
  const trip = await getTrip(ctx, id, true);
  if (trip?.status !== "DRAFT") notFound();
  return (
    <Screen title="Registrar salida" back={{ href: `/mis-viajes/${id}`, label: trip.folio }}>
      <div className="surface p-4">
        <OdometerForm mine id={id} odometer={trip.odometer?.toString() ?? ""} />
      </div>
    </Screen>
  );
}
