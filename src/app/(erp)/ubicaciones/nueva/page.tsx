import { pageContext } from "@/core/context";
import { LocationForm, warehouseOptions } from "@/modules/inventory";
import { Sheet } from "@/ui/sheet";

export default async function NewLocationPage() {
  const ctx = await pageContext("warehouse.write");
  return (
    <Sheet trail={[{ href: "/ubicaciones", label: "Ubicaciones" }]} title="Nueva ubicación">
      <LocationForm warehouses={await warehouseOptions(ctx, { usesLocations: true })} />
    </Sheet>
  );
}
