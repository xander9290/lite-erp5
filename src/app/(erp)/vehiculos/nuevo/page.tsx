import { pageContext } from "@/core/context";
import { driverOptions, VehicleForm } from "@/modules/fleet";
import { Sheet } from "@/ui/sheet";

export default async function NewVehiclePage() {
  const ctx = await pageContext("fleet.write");
  return (
    <Sheet trail={[{ href: "/vehiculos", label: "Vehículos" }]} title="Nuevo vehículo">
      <VehicleForm drivers={await driverOptions(ctx)} />
    </Sheet>
  );
}
