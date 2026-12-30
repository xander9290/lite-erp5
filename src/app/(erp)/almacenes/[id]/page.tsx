import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { getWarehouse, WarehouseForm } from "@/modules/inventory";
import { Sheet } from "@/ui/sheet";

export default async function WarehousePage({ params }: PageProps<"/almacenes/[id]">) {
  const ctx = await pageContext("warehouse.read");
  const { id } = await params;
  const warehouse = await getWarehouse(ctx, id);
  if (!warehouse) notFound();
  return (
    <Sheet trail={[{ href: "/almacenes", label: "Almacenes" }]} title={warehouse.name}>
      <WarehouseForm
        id={id}
        warehouse={warehouse}
        readOnly={!can(ctx.permissions, "warehouse.write")}
      />
    </Sheet>
  );
}
