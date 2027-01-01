import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { can } from "@/core/permissions";
import { countWaiting, weigh } from "@/modules/devices";
import { myShift } from "@/modules/pos";
import { setSoldOut } from "@/modules/products";
import { countPending, Counter, genericCustomer, saleCustomer } from "@/modules/sales";
import { Related } from "@/ui/related";
import { Sheet } from "@/ui/sheet";
import { restaurantMenu } from "./menu";

export default async function CounterPage() {
  const ctx = await pageContext("pos.use");
  const shift = await myShift(ctx);
  if (!shift) redirect("/turnos/nuevo");
  const { id: customerId, name } = await genericCustomer(ctx);
  const menu =
    shift.register.mode === "RESTAURANT"
      ? await restaurantMenu(ctx, shift.warehouse.branchId)
      : undefined;
  const pending = await countPending(ctx);
  const waiting = await countWaiting(ctx);
  // Otro en cada venta: al guardar una, la pantalla queda limpia para la siguiente.
  const id = randomUUID();
  return (
    <Sheet
      fill
      title="Vender"
      tools={
        <Related
          items={[
            waiting > 0 && { href: "/impresiones", label: "Sin imprimir", count: waiting },
            { href: "/caja/buscar", label: "Buscar ticket" },
            pending > 0 && { href: "/caja/pendientes", label: "Pendientes", count: pending },
            { href: `/turnos/${shift.id}`, label: `${shift.register.name} · ${shift.folio}` },
          ]}
        />
      }
    >
      <Counter
        key={id}
        id={id}
        values={{
          customerId,
          customerLabel: name,
          warehouseId: shift.warehouseId,
          salespersonId: "",
          attendedById: "",
          date: today(),
          cfdiUse: "",
          shippingMethodId: "",
          deliveryAddressId: "",
          notes: "",
          lines: [],
        }}
        customer={await saleCustomer(ctx, customerId)}
        products={menu?.products ?? []}
        menu={menu?.buttons}
        onSoldOut={setSoldOut}
        weigh={shift.register.scaleId ? weigh : undefined}
        canPrice={can(ctx.permissions, "sale.price")}
      />
    </Sheet>
  );
}
