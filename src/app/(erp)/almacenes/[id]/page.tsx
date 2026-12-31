import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { getWarehouse, WarehouseForm } from "@/modules/inventory";
import { branchOptions, HistoryButton } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

export default async function WarehousePage({ params }: PageProps<"/almacenes/[id]">) {
  const ctx = await pageContext("warehouse.read");
  const { id } = await params;
  const warehouse = await getWarehouse(ctx, id);
  if (!warehouse) notFound();
  return (
    <Sheet
      create={can(ctx.permissions, "warehouse.write") && "/almacenes/nuevo"}
      trail={[{ href: "/almacenes", label: "Almacenes" }]}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="warehouse" id={id} />}
      title={warehouse.name}
    >
      <WarehouseForm
        id={id}
        warehouse={warehouse}
        branches={await branchOptions(ctx, [warehouse.branchId])}
        readOnly={!can(ctx.permissions, "warehouse.write")}
      />
    </Sheet>
  );
}
