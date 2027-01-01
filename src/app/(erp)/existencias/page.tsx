import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { listStock, usesLocations, usesTransit, warehouseOptions } from "@/modules/inventory";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function StockPage({ searchParams }: PageProps<"/existencias">) {
  const ctx = await pageContext("stock.read");
  const params = await listParams(searchParams, ["almacen", "estado"]);
  const [stock, warehouses, locations, transit] = await Promise.all([
    listStock(ctx, params),
    warehouseOptions(ctx),
    usesLocations(ctx),
    usesTransit(ctx),
  ]);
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
              { value: "apartado", label: "Con apartado" },
              ...(transit ? [{ value: "transito", label: "En tránsito" }] : []),
              { value: "bajo", label: "Bajo el mínimo" },
              { value: "negativas", label: "En negativo" },
            ],
          },
        ]}
        {...stock}
        columns={[
          { label: "Producto", sort: "producto", render: (s) => s.name },
          { label: "SKU", sort: "sku", render: (s) => s.sku },
          { label: "Almacén", sort: "almacen", render: (s) => s.warehouse },
          ...(locations
            ? [
                {
                  label: "Ubicación",
                  sort: "ubicacion",
                  render: (s: (typeof stock.rows)[number]) => s.location,
                },
              ]
            : []),
          {
            label: "Existencia",
            sort: "existencia",
            numeric: true,
            render: (s) => s.quantity,
          },
          {
            label: "Apartado",
            sort: "apartado",
            numeric: true,
            render: (s) => <span title={s.reserved && "Vendido y sin surtir"}>{s.reserved}</span>,
          },
          {
            label: "Disponible",
            sort: "disponible",
            numeric: true,
            render: (s) => (
              <span
                className={s.alert ? "font-semibold text-error" : ""}
                title={s.alert ? "Bajo el mínimo o en negativo" : undefined}
              >
                {s.available}
              </span>
            ),
          },
          ...(transit
            ? [
                {
                  label: "En tránsito",
                  sort: "transito",
                  numeric: true,
                  render: (s: (typeof stock.rows)[number]) => (
                    <span title={s.transit && "Viene en camino de otra sucursal"}>{s.transit}</span>
                  ),
                },
              ]
            : []),
          { label: "Mínimo", sort: "minimo", render: (s) => s.minimum, numeric: true },
          ...(can(ctx.permissions, "stock.cost")
            ? [
                {
                  label: "Costo promedio",
                  sort: "costo",
                  render: (s: (typeof stock.rows)[number]) => s.cost,
                  numeric: true,
                },
                {
                  label: "Valor",
                  sort: "valor",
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
