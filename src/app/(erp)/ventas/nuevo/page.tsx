import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { can } from "@/core/permissions";
import { memberOptions, myMembershipId } from "@/modules/admin";
import { usesLots, warehouseOptions } from "@/modules/inventory";
import { SaleForm } from "@/modules/sales";
import { Sheet } from "@/ui/sheet";

export default async function NewSalePage() {
  const ctx = await pageContext("sale.write");
  return (
    <Sheet trail={[{ href: "/ventas", label: "Ventas" }]} title="Nueva venta">
      <SaleForm
        warehouses={await warehouseOptions(ctx)}
        members={await memberOptions(ctx)}
        me={await myMembershipId(ctx)}
        today={today()}
        lots={await usesLots(ctx)}
        canPrice={can(ctx.permissions, "sale.price")}
        canConfirm={false}
      />
    </Sheet>
  );
}
