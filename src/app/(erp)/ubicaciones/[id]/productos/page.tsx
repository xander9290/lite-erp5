import Link from "next/link";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { getLocationStock, locationOptions, RelocateButton } from "@/modules/inventory";
import { Rows } from "@/ui/document-view";
import { Sheet } from "@/ui/sheet";

export default async function LocationProductsPage({
  params,
}: PageProps<"/ubicaciones/[id]/productos">) {
  const ctx = await pageContext("warehouse.read", "stock.read");
  const { id } = await params;
  const location = await getLocationStock(ctx, id);
  if (!location) notFound();
  const { code, warehouseId, rows } = location;
  const others = (await locationOptions(ctx)).filter(
    (l) => l.warehouseId === warehouseId && l.value !== id,
  );
  return (
    <Sheet
      trail={[
        { href: "/ubicaciones", label: "Ubicaciones" },
        { href: `/ubicaciones/${id}`, label: code },
      ]}
      title="Productos"
    >
      {rows.length ? (
        <Rows
          rows={rows}
          columns={[
            {
              label: "Producto",
              render: (r) => (
                <>
                  {can(ctx.permissions, "product.read") ? (
                    <Link href={`/productos/${r.productId}`} className="link link-hover">
                      {r.name}
                    </Link>
                  ) : (
                    r.name
                  )}
                  {r.usual && (
                    <span className="ml-2 badge badge-soft badge-sm badge-primary">Habitual</span>
                  )}
                </>
              ),
            },
            { label: "SKU", render: (r) => r.sku },
            rows.some((r) => r.lotCode) && { label: "Lote o serie", render: (r) => r.lotCode },
            { label: "Existencia", render: (r) => `${r.quantity} ${r.unit}`, numeric: true },
          ]}
          action={
            can(ctx.permissions, "stock.confirm")
              ? (r) =>
                  r.movable && (
                    <RelocateButton
                      from={{
                        productId: r.productId,
                        warehouseId,
                        locationId: id,
                        lotCode: r.lotCode,
                        quantity: r.quantity,
                      }}
                      label={`${code} · ${r.name}`}
                      options={others}
                    />
                  )
              : undefined
          }
        />
      ) : (
        <p className="p-4 text-sm">Esta ubicación está vacía.</p>
      )}
    </Sheet>
  );
}
