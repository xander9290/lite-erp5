import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { HistoryButton } from "@/modules/admin";
import { warehouseOptions } from "@/modules/inventory";
import { getRegister, RegisterForm } from "@/modules/pos";
import { Sheet } from "@/ui/sheet";

export default async function RegisterPage({ params }: PageProps<"/cajas/[id]">) {
  const ctx = await pageContext("pos.supervise");
  const { id } = await params;
  const register = await getRegister(ctx, id);
  if (!register) notFound();
  const { values, branchId } = register;
  return (
    <Sheet
      create="/cajas/nuevo"
      trail={[{ href: "/cajas", label: "Cajas" }]}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="register" id={id} />}
      title={values.name}
    >
      <RegisterForm
        id={id}
        register={values}
        warehouses={await warehouseOptions(ctx, { branchId, current: [values.warehouseId] })}
      />
    </Sheet>
  );
}
