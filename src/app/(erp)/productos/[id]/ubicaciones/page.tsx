import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { getProductLocations, locationOptions, RelocateButton } from "@/modules/inventory";
import { Rows } from "@/ui/document-view";
import { Related } from "@/ui/related";
import { Sheet } from "@/ui/sheet";

export default async function ProductLocationsPage({
  params,
}: PageProps<"/productos/[id]/ubicaciones">) {
  const ctx = await pageContext("product.read", "stock.read");
  const { id } = await params;
  const product = await getProductLocations(ctx, id);
  if (!product) notFound();
  const locations = await locationOptions(ctx);
  const { rows, tracked } = product;
  return (
    <Sheet
      trail={[
        { href: "/productos", label: "Productos" },
        { href: `/productos/${id}`, label: product.name },
      ]}
      title="Ubicaciones"
      status={<Related items={[{ href: `/existencias/${id}`, label: "Existencias" }]} />}
    >
      {rows.length ? (
        <Rows
          rows={rows}
          columns={[
            { label: "Almacén", render: (r) => r.warehouse },
            {
              label: "Ubicación",
              render: (r) =>
                r.code ? (
                  <>
                    {r.code}
                    {r.usual && (
                      <span className="ml-2 badge badge-soft badge-sm badge-primary">Habitual</span>
                    )}
                  </>
                ) : (
                  <span className="opacity-70">Sin ubicación</span>
                ),
            },
            rows.some((r) => r.description) && {
              label: "Descripción",
              render: (r) => r.description,
            },
            tracked && { label: "Lote o serie", render: (r) => r.lotCode },
            { label: "Existencia", render: (r) => r.quantity, numeric: true },
          ]}
          action={
            can(ctx.permissions, "stock.confirm")
              ? (r) =>
                  r.movable && (
                    <RelocateButton
                      from={{
                        productId: id,
                        warehouseId: r.warehouseId,
                        locationId: r.locationId,
                        lotCode: r.lotCode,
                        quantity: r.movable,
                      }}
                      label={r.code || "Sin ubicación"}
                      options={locations.filter(
                        (l) => l.warehouseId === r.warehouseId && l.value !== r.locationId,
                      )}
                    />
                  )
              : undefined
          }
        />
      ) : (
        <p className="p-4 text-sm">Sin existencias en los almacenes que usan ubicaciones.</p>
      )}
    </Sheet>
  );
}
