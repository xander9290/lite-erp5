import { pageContext } from "@/core/context";
import { today } from "@/core/dates";
import { can } from "@/core/permissions";
import { memberOptions, myMembershipId } from "@/modules/admin";
import { usesLots, warehouseOptions } from "@/modules/inventory";
import { SaleForm, shippingOptions } from "@/modules/sales";
import { Sheet } from "@/ui/sheet";
import { Steps } from "@/ui/steps";

export default async function NewSalePage() {
  const ctx = await pageContext("sale.write");
  return (
    <Sheet
      status={<Steps steps={["Borrador", "Confirmada", "Cobrada"]} current={0} />}
      trail={[{ href: "/ventas", label: "Ventas" }]}
      title="Nueva venta"
    >
      <SaleForm
        warehouses={await warehouseOptions(ctx, ctx)}
        members={await memberOptions(ctx)}
        shipping={await shippingOptions(ctx)}
        me={await myMembershipId(ctx)}
        today={today()}
        lots={await usesLots(ctx)}
        canPrice={can(ctx.permissions, "sale.price")}
        canConfirm={false}
      />
    </Sheet>
  );
}
