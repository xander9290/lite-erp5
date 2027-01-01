import Link from "next/link";
import { redirect } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { freeRegisters, myShift, OpenShiftForm } from "@/modules/pos";
import { Sheet } from "@/ui/sheet";

export default async function NewShiftPage() {
  const ctx = await pageContext("pos.use");
  const mine = await myShift(ctx);
  if (mine) redirect("/caja");
  const registers = await freeRegisters(ctx);
  return (
    <Sheet trail={[{ href: "/turnos", label: "Turnos" }]} title="Abrir turno">
      {registers.length ? (
        <OpenShiftForm registers={registers} />
      ) : (
        <p className="p-4 text-sm">
          No hay cajas libres en esta sucursal.{" "}
          {can(ctx.permissions, "pos.supervise") && (
            <Link href="/cajas/nuevo" className="link link-primary">
              Crear una caja
            </Link>
          )}
        </p>
      )}
    </Sheet>
  );
}
