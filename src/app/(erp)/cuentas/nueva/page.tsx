import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { BILL_TYPES } from "@/core/menu";
import { can } from "@/core/permissions";
import { setSoldOut } from "@/modules/products";
import {
  Counter,
  genericCustomer,
  getTable,
  newBillWarehouse,
  saleCustomer,
} from "@/modules/sales";
import { Sheet } from "@/ui/sheet";
import { restaurantMenu } from "../../caja/menu";

const trail = [{ href: "/cuentas", label: "Cuentas" }];

export default async function NewBillPage({ searchParams }: PageProps<"/cuentas/nueva">) {
  const ctx = await pageContext("pos.order");
  const { mesa, tipo } = await searchParams;
  const table = mesa ? await getTable(ctx, String(mesa)) : null;
  if (mesa && !table) notFound();
  if (table?.billId) redirect(`/cuentas/${table.billId}`);
  const type = table ? "TABLE" : tipo === "domicilio" ? "DELIVERY" : "TAKEOUT";
  const title = table?.name ?? BILL_TYPES[type];
  const warehouse = await newBillWarehouse(ctx);
  if (!warehouse)
    return (
      <Sheet trail={trail} title={title}>
        <p className="p-4">Esta sucursal no tiene una caja de restaurante activa.</p>
      </Sheet>
    );
  const { id: customerId, name } = await genericCustomer(ctx);
  const menu = await restaurantMenu(ctx, warehouse.branchId);
  return (
    <Sheet fill trail={trail} title={title}>
      <Counter
        id={randomUUID()}
        bill={{
          canCharge: can(ctx.permissions, "pos.use"),
          values: {
            ...{ type, tableId: table ? String(mesa) : null, guests: "", name: "", phone: "" },
            ...{ address: "", version: 0 },
          },
        }}
        values={{
          customerId,
          customerLabel: name,
          warehouseId: warehouse.id,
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
        products={menu.products}
        menu={menu.buttons}
        onSoldOut={setSoldOut}
        canPrice={can(ctx.permissions, "sale.price")}
      />
    </Sheet>
  );
}
