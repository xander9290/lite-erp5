import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getTrip, OdometerForm } from "@/modules/distribution";
import { km } from "@/modules/fleet";
import { Sheet } from "@/ui/sheet";

export default async function ReturnPage({ params }: PageProps<"/viajes/[id]/regreso">) {
  const ctx = await pageContext("delivery.write");
  const { id } = await params;
  const trip = await getTrip(ctx, id);
  if (trip?.status !== "ON_ROUTE") notFound();
  return (
    <Sheet
      trail={[
        { href: "/viajes", label: "Viajes" },
        { href: `/viajes/${id}`, label: trip.folio },
      ]}
      title="Registrar regreso"
    >
      <OdometerForm id={id} odometer="" departed={km(trip.departOdometer)} />
    </Sheet>
  );
}
