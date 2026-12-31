import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getTrip, OdometerForm } from "@/modules/distribution";
import { km } from "@/modules/fleet";
import { Screen } from "../../screen";

export default async function MyReturnPage({ params }: PageProps<"/mis-viajes/[id]/regreso">) {
  const ctx = await pageContext("delivery.drive");
  const { id } = await params;
  const trip = await getTrip(ctx, id, true);
  if (trip?.status !== "ON_ROUTE") notFound();
  return (
    <Screen title="Registrar regreso" back={{ href: `/mis-viajes/${id}`, label: trip.folio }}>
      <div className="surface p-4">
        <OdometerForm mine id={id} odometer="" departed={km(trip.departOdometer)} />
      </div>
    </Screen>
  );
}
