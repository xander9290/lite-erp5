import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getTrip, lacksWaybill, OdometerForm } from "@/modules/distribution";
import { Sheet } from "@/ui/sheet";

export default async function DepartPage({ params }: PageProps<"/viajes/[id]/salida">) {
  const ctx = await pageContext("delivery.write");
  const { id } = await params;
  const trip = await getTrip(ctx, id);
  if (trip?.status !== "DRAFT") notFound();
  return (
    <Sheet
      trail={[
        { href: "/viajes", label: "Viajes" },
        { href: `/viajes/${id}`, label: trip.folio },
      ]}
      title="Registrar salida"
    >
      <OdometerForm
        id={id}
        odometer={trip.odometer?.toString() ?? ""}
        withoutWaybill={await lacksWaybill(ctx, id)}
      />
    </Sheet>
  );
}
