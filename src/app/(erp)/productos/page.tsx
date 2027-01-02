import { FileUp } from "lucide-react";
import Link from "next/link";
import { pageContext } from "@/core/context";
import { listParams } from "@/core/list";
import { can } from "@/core/permissions";
import { listProducts, productOptions } from "@/modules/products";
import { DataTable } from "@/ui/data-table";
import { Sheet } from "@/ui/sheet";

export default async function ProductsPage({ searchParams }: PageProps<"/productos">) {
  const ctx = await pageContext("product.read");
  const params = await listParams(searchParams, ["categoria", "estado"]);
  const [products, { categories }] = await Promise.all([
    listProducts(ctx, params),
    productOptions(ctx),
  ]);
  return (
    <Sheet
      fill
      title="Productos"
      tools={
        can(ctx.permissions, "product.write") && (
          <Link href="/productos/importar" className="btn btn-ghost btn-sm">
            <FileUp size={15} aria-hidden="true" />
            Importar
          </Link>
        )
      }
      action={
        can(ctx.permissions, "product.write") && {
          href: "/productos/nuevo",
          label: "Nuevo producto",
        }
      }
    >
      <DataTable
        path="/productos"
        params={params}
        filters={[
          {
            name: "categoria",
            label: "Categoría",
            options: [{ value: "", label: "Todas las categorías" }, ...categories],
          },
          {
            name: "estado",
            label: "Estado",
            options: [
              { value: "", label: "Activos" },
              { value: "archivados", label: "Archivados" },
            ],
          },
        ]}
        {...products}
        columns={[
          { label: "Nombre", sort: "nombre", render: (p) => p.name },
          { label: "SKU", sort: "sku", render: (p) => p.sku },
          { label: "Categoría", sort: "categoria", render: (p) => p.category },
          { label: "Unidad", render: (p) => p.unit.symbol },
          { label: "Precio", sort: "precio", render: (p) => p.price, numeric: true },
          { label: "Con impuestos", render: (p) => p.priceWithTaxes, numeric: true },
        ]}
        rowHref={(p) => `/productos/${p.id}`}
      />
    </Sheet>
  );
}
