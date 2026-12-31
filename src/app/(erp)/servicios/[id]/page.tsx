import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { showDate } from "@/core/dates";
import { can } from "@/core/permissions";
import { HistoryButton } from "@/modules/admin";
import { getService, ServiceForm, vehicleOptions } from "@/modules/fleet";
import { Related } from "@/ui/related";
import { Sheet } from "@/ui/sheet";

export default async function ServicePage({ params }: PageProps<"/servicios/[id]">) {
  const ctx = await pageContext("fleet.read");
  const { id } = await params;
  const service = await getService(ctx, id);
  if (!service) notFound();
  const { vehicleId } = service;
  const vehicles = await vehicleOptions(ctx, vehicleId);
  const canWrite = can(ctx.permissions, "fleet.write");
  return (
    <Sheet
      create={canWrite && `/servicios/nuevo?vehiculo=${vehicleId}`}
      trail={[{ href: "/servicios", label: "Servicios" }]}
      tools={
        can(ctx.permissions, "audit.read") && <HistoryButton entity="vehicleService" id={id} />
      }
      title={`${vehicles.find((v) => v.value === vehicleId)?.label} · ${showDate(service.date)}`}
      status={<Related items={[{ href: `/vehiculos/${vehicleId}`, label: "Vehículo" }]} />}
    >
      <ServiceForm id={id} values={service} vehicles={vehicles} readOnly={!canWrite} />
    </Sheet>
  );
}
