import { pageContext } from "@/core/context";
import { WarehouseForm } from "@/modules/inventory";
import { Sheet } from "@/ui/sheet";

export default async function NewWarehousePage() {
  await pageContext("warehouse.write");
  return (
    <Sheet trail={[{ href: "/almacenes", label: "Almacenes" }]} title="Nuevo almacén">
      <WarehouseForm />
    </Sheet>
  );
}
