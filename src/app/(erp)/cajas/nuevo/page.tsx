import { pageContext } from "@/core/context";
import { warehouseOptions } from "@/modules/inventory";
import { RegisterForm } from "@/modules/pos";
import { Sheet } from "@/ui/sheet";

export default async function NewRegisterPage() {
  const ctx = await pageContext("pos.supervise");
  return (
    <Sheet trail={[{ href: "/cajas", label: "Cajas" }]} title="Nueva caja">
      <RegisterForm warehouses={await warehouseOptions(ctx, { branchId: ctx.branchId })} />
    </Sheet>
  );
}
