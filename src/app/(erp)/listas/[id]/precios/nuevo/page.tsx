import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getPriceList, ProductTiersForm } from "@/modules/price-lists";
import { findProducts } from "@/modules/products";
import { Sheet } from "@/ui/sheet";

export default async function NewTiersPage({ params }: PageProps<"/listas/[id]/precios/nuevo">) {
  const ctx = await pageContext("priceList.read", "product.price");
  const { id } = await params;
  const list = await getPriceList(ctx, id);
  if (!list) notFound();
  return (
    <Sheet
      trail={[
        { href: "/listas", label: "Listas de precios" },
        { href: `/listas/${id}`, label: list.values.name },
      ]}
      title="Agregar producto"
    >
      <ProductTiersForm priceListId={id} search={findProducts} />
    </Sheet>
  );
}
