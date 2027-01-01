import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { TripForm } from "@/modules/distribution";
import { driverOptions, vehicleOptions } from "@/modules/fleet";
import { Sheet } from "@/ui/sheet";
import { Steps } from "@/ui/steps";

export default async function NewTripPage() {
  const ctx = await pageContext("delivery.write");
  return (
    <Sheet
      trail={[{ href: "/viajes", label: "Viajes" }]}
      title="Nuevo viaje"
      status={<Steps steps={["Borrador", "En ruta", "Terminado"]} current={0} />}
    >
      <TripForm
        vehicles={await vehicleOptions(ctx)}
        drivers={await driverOptions(ctx)}
        values={{
          vehicleId: "",
          driverId: "",
          date: today(),
          notes: "",
          departTime: "",
          federalRoad: "",
          stops: [{ cargoId: "", cargoLabel: "", km: "", arrivalTime: "" }],
        }}
      />
    </Sheet>
  );
}
