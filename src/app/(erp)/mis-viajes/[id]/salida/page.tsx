import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { getTrip, lacksWaybill, OdometerForm } from "@/modules/distribution";
import { Screen } from "../../screen";

export default async function MyDeparturePage({ params }: PageProps<"/mis-viajes/[id]/salida">) {
  const ctx = await pageContext("delivery.drive");
  const { id } = await params;
  const trip = await getTrip(ctx, id, true);
  if (trip?.status !== "DRAFT") notFound();
  const lacks = await lacksWaybill(ctx, id);
  const isOffice = can(ctx.permissions, "delivery.write");
  return (
    <Screen title="Registrar salida" back={{ href: `/mis-viajes/${id}`, label: trip.folio }}>
      <div className="surface p-4">
        {lacks && !isOffice ? (
          <p role="alert">
            Falta la Carta Porte de este viaje, o cambió después de timbrarla. Pide a la oficina que
            la timbre para poder salir.
          </p>
        ) : (
          <OdometerForm
            mine
            id={id}
            odometer={trip.odometer?.toString() ?? ""}
            withoutWaybill={lacks}
          />
        )}
      </div>
    </Screen>
  );
}
