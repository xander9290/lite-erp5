import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { HistoryButton } from "@/modules/admin";
import { getLocation, getLocationStock, LocationForm, warehouseOptions } from "@/modules/inventory";
import { Related } from "@/ui/related";
import { Sheet } from "@/ui/sheet";

export default async function LocationPage({ params }: PageProps<"/ubicaciones/[id]">) {
  const ctx = await pageContext("warehouse.read");
  const { id } = await params;
  const location = await getLocation(ctx, id);
  if (!location) notFound();
  const stock = can(ctx.permissions, "stock.read") && (await getLocationStock(ctx, id));
  return (
    <Sheet
      create={can(ctx.permissions, "warehouse.write") && "/ubicaciones/nueva"}
      trail={[{ href: "/ubicaciones", label: "Ubicaciones" }]}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="location" id={id} />}
      title={location.code}
      status={
        <Related
          items={[
            stock && {
              href: `/ubicaciones/${id}/productos`,
              label: "Productos",
              count: stock.products,
            },
          ]}
        />
      }
    >
      <LocationForm
        id={id}
        location={location}
        warehouses={await warehouseOptions(ctx, {
          usesLocations: true,
          current: [location.warehouseId],
        })}
        readOnly={!can(ctx.permissions, "warehouse.write")}
      />
    </Sheet>
  );
}
