import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { listPriceLists } from "@/modules/price-lists";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function PriceListsPage({ searchParams }: PageProps<"/listas">) {
  const ctx = await pageContext("priceList.read");
  const params = await listParams(searchParams, ["estado"]);
  return (
    <Sheet
      fill
      title="Listas de precios"
      action={
        can(ctx.permissions, "product.price") && { href: "/listas/nuevo", label: "Nueva lista" }
      }
    >
      <DataTable
        path="/listas"
        params={params}
        filters={[
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Activas" },
              { value: "archivados", label: "Archivadas" },
            ],
          },
        ]}
        {...await listPriceLists(ctx, params)}
        columns={[
          { label: "Nombre", sort: "nombre", render: (l) => l.name },
          {
            label: "Descuento general",
            sort: "descuento",
            render: (l) => l.discount,
            numeric: true,
          },
          { label: "Clientes", sort: "clientes", render: (l) => l.customers, numeric: true },
        ]}
        rowHref={(l) => `/listas/${l.id}`}
      />
    </Sheet>
  );
}
