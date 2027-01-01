import Link from "next/link";
import { pageContext } from "@/core/context";
import { bridgeOptions, DeviceForm } from "@/modules/devices";
import { areaOptions } from "@/modules/products";
import { Sheet } from "@/ui/sheet";

export default async function NewDevicePage() {
  const ctx = await pageContext("pos.supervise");
  const bridges = await bridgeOptions(ctx, ctx.branchId);
  return (
    <Sheet trail={[{ href: "/equipos", label: "Impresoras y básculas" }]} title="Nuevo equipo">
      {bridges.length ? (
        <DeviceForm bridges={bridges} areas={await areaOptions(ctx)} />
      ) : (
        <p className="p-4">
          Primero{" "}
          <Link href="/puentes/nuevo" className="link">
            crea un puente
          </Link>
          : el programa del local que habla con los equipos.
        </p>
      )}
    </Sheet>
  );
}
