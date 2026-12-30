import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { listStock, warehouseOptions } from "@/modules/inventory";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function StockPage({ searchParams }: PageProps<"/existencias">) {
  const ctx = await pageContext("stock.read");
  const params = await listParams(searchParams, ["almacen", "estado"]);
  const [stock, warehouses] = await Promise.all([listStock(ctx, params), warehouseOptions(ctx)]);
  return (
    <Sheet fill title="Existencias">
      <DataTable
        path="/existencias"
        params={params}
        filters={[
          {
            name: "almacen",
            label: "Almacén",
            options: [{ value: "", label: "Todos los almacenes" }, ...warehouses],
          },
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Todos los productos" },
              { value: "con", label: "Con existencias" },
              { value: "bajo", label: "Bajo el mínimo" },
              { value: "negativas", label: "En negativo" },
            ],
          },
        ]}
        {...stock}
        columns={[
          { label: "Producto", render: (s) => s.name },
          { label: "SKU", render: (s) => s.sku },
          { label: "Almacén", render: (s) => s.warehouse },
          {
            label: "Existencia",
            numeric: true,
            render: (s) => (
              <span
                className={s.alert ? "font-semibold text-error" : ""}
                title={s.alert ? "Bajo el mínimo o en negativo" : undefined}
              >
                {s.quantity}
              </span>
            ),
          },
          { label: "Mínimo", render: (s) => s.minimum, numeric: true },
          ...(can(ctx.permissions, "stock.cost")
            ? [
                {
                  label: "Costo promedio",
                  render: (s: (typeof stock.rows)[number]) => s.cost,
                  numeric: true,
                },
                {
                  label: "Valor",
                  render: (s: (typeof stock.rows)[number]) => s.value,
                  numeric: true,
                },
              ]
            : []),
        ]}
        rowHref={(s) => `/existencias/${s.productId}`}
      />
    </Sheet>
  );
}
