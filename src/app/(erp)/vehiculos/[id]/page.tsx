import { Wrench } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { HistoryButton } from "@/modules/admin";
import {
  driverOptions,
  getVehicle,
  NextServiceText,
  VehicleForm,
  vehicleServices,
} from "@/modules/fleet";
import { Related } from "@/ui/related";
import { Sheet } from "@/ui/sheet";

export default async function VehiclePage({ params }: PageProps<"/vehiculos/[id]">) {
  const ctx = await pageContext("fleet.read");
  const { id } = await params;
  const vehicle = await getVehicle(ctx, id);
  if (!vehicle) notFound();
  const services = await vehicleServices(ctx, id);
  const canWrite = can(ctx.permissions, "fleet.write");
  return (
    <Sheet
      create={canWrite && "/vehiculos/nuevo"}
      trail={[{ href: "/vehiculos", label: "Vehículos" }]}
      tools={
        <>
          {canWrite && vehicle.active && (
            <Link href={`/servicios/nuevo?vehiculo=${id}`} className="btn btn-secondary btn-sm">
              <Wrench size={15} aria-hidden="true" />
              Registrar servicio
            </Link>
          )}
          {can(ctx.permissions, "audit.read") && <HistoryButton entity="vehicle" id={id} />}
        </>
      }
      status={
        <>
          {services.next && (
            <p className="text-sm">
              Próximo servicio: <NextServiceText next={services.next} />
            </p>
          )}
          {services.spent && <p className="text-sm">Gastado en servicios: {services.spent}</p>}
          <Related
            items={[
              { href: `/servicios?vehiculo=${id}`, label: "Servicios", count: services.count },
              can(ctx.permissions, "delivery.read") && {
                href: `/viajes?vehiculo=${id}`,
                label: "Viajes",
              },
            ]}
          />
        </>
      }
      title={vehicle.name}
    >
      <VehicleForm
        id={id}
        vehicle={vehicle}
        drivers={await driverOptions(ctx, vehicle.driverId)}
        readOnly={!canWrite}
      />
    </Sheet>
  );
}
