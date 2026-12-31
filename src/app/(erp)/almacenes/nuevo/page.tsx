import { pageContext } from "@/core/context";
import { branchOptions } from "@/modules/admin";
import { WarehouseForm } from "@/modules/inventory";
import { Sheet } from "@/ui/sheet";

export default async function NewWarehousePage({ searchParams }: PageProps<"/almacenes/nuevo">) {
  const ctx = await pageContext("warehouse.write");
  const { sucursal } = await searchParams;
  const branches = await branchOptions(ctx);
  return (
    <Sheet trail={[{ href: "/almacenes", label: "Almacenes" }]} title="Nuevo almacén">
      <WarehouseForm
        branches={branches}
        branchId={branches.find((b) => b.value === sucursal)?.value ?? ctx.branchId}
      />
    </Sheet>
  );
}
