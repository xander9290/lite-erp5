import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { HistoryButton } from "@/modules/admin";
import { bridgeOptions, DeviceForm, getDevice, TestDevice } from "@/modules/devices";
import { areaOptions } from "@/modules/products";
import { Sheet } from "@/ui/sheet";

export default async function DevicePage({ params }: PageProps<"/equipos/[id]">) {
  const ctx = await pageContext("pos.supervise");
  const { id } = await params;
  const device = await getDevice(ctx, id);
  if (!device) notFound();
  const { values, branchId } = device;
  return (
    <Sheet
      create="/equipos/nuevo"
      trail={[{ href: "/equipos", label: "Impresoras y básculas" }]}
      title={values.name}
      tools={
        <>
          {values.active && <TestDevice id={id} />}
          {can(ctx.permissions, "audit.read") && <HistoryButton entity="device" id={id} />}
        </>
      }
    >
      <DeviceForm
        id={id}
        device={values}
        areas={await areaOptions(ctx)}
        bridges={await bridgeOptions(ctx, branchId, values.bridgeId)}
      />
    </Sheet>
  );
}
