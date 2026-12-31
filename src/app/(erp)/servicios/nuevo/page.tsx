import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { listParams } from "@/core/list";
import { ServiceForm, vehicleOptions } from "@/modules/fleet";
import { Sheet } from "@/ui/sheet";

export default async function NewServicePage({ searchParams }: PageProps<"/servicios/nuevo">) {
  const ctx = await pageContext("fleet.write");
  const { vehiculo } = (await listParams(searchParams, ["vehiculo"])).filters;
  const vehicles = await vehicleOptions(ctx);
  return (
    <Sheet trail={[{ href: "/servicios", label: "Servicios" }]} title="Nuevo servicio">
      <ServiceForm
        vehicles={vehicles}
        values={{
          vehicleId: vehicles.some((v) => v.value === vehiculo) ? vehiculo : "",
          date: today(),
          type: "",
          description: "",
          odometer: "",
          supplierId: "",
          supplierLabel: "",
          reference: "",
          cost: "",
          nextDate: "",
          nextOdometer: "",
          cancelled: false,
        }}
      />
    </Sheet>
  );
}
