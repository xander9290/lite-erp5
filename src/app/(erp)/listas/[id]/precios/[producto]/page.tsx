import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { getPriceList, getProductTiers, ProductTiersForm } from "@/modules/price-lists";
import { Sheet } from "@/ui/sheet";

export default async function TiersPage({ params }: PageProps<"/listas/[id]/precios/[producto]">) {
  const ctx = await pageContext("priceList.read");
  const { id, producto } = await params;
  const [list, product] = await Promise.all([
    getPriceList(ctx, id),
    getProductTiers(ctx, id, producto),
  ]);
  if (!list || !product) notFound();
  return (
    <Sheet
      trail={[
        { href: "/listas", label: "Listas de precios" },
        { href: `/listas/${id}`, label: list.values.name },
      ]}
      title={product.name}
    >
      <p className="border-b border-base-300 px-4 py-2 text-sm">
        Lista {list.values.name} · precio base {product.base}
      </p>
      <ProductTiersForm
        priceListId={id}
        tiers={product.values}
        readOnly={!can(ctx.permissions, "product.price")}
      />
    </Sheet>
  );
}
