import { pageContext } from "@/core/context";
import { preparable, PrepareForm, warehouseOptions } from "@/modules/inventory";
import { Sheet } from "@/ui/sheet";

export default async function PreparePage({ searchParams }: PageProps<"/movimientos/preparar">) {
  const ctx = await pageContext("stock.confirm");
  const { producto } = await searchParams;
  const products = await preparable(ctx);
  return (
    <Sheet trail={[{ href: "/movimientos", label: "Movimientos" }]} title="Preparar">
      {products.length ? (
        <PrepareForm
          products={products}
          productId={products.find((p) => p.value === producto)?.value ?? ""}
          warehouses={await warehouseOptions(ctx, ctx)}
        />
      ) : (
        <p className="p-3 text-sm">
          Ningún producto se prepara todavía. Agrega su receta a un bien, en Productos.
        </p>
      )}
    </Sheet>
  );
}
