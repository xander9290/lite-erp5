import { Plus } from "lucide-react";
import Link from "next/link";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { driverOptions } from "@/modules/fleet";
import { DeliveryBoard, deliveryBoard } from "@/modules/sales";
import { AutoRefresh } from "@/ui/auto-refresh";
import { Sheet, SheetActions } from "@/ui/sheet";

export default async function DeliveriesPage() {
  const ctx = await pageContext("pos.order");
  const [board, drivers] = await Promise.all([deliveryBoard(ctx), driverOptions(ctx)]);
  return (
    <Sheet title="Domicilios">
      <AutoRefresh seconds={10} />
      <SheetActions>
        <Link href="/cuentas/nueva?tipo=domicilio" className="btn btn-primary btn-sm">
          <Plus size={15} aria-hidden="true" />A domicilio
        </Link>
      </SheetActions>
      {!drivers.length && (
        <p role="status" className="m-4 alert alert-warning">
          Aún no hay repartidores. Se dan de alta en Flota › Choferes.
        </p>
      )}
      <DeliveryBoard {...board} drivers={drivers} canCharge={can(ctx.permissions, "pos.use")} />
    </Sheet>
  );
}
