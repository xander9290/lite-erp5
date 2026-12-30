import { pageContext } from "@/core/context";
import { PriceListForm } from "@/modules/price-lists";
import { Sheet } from "@/ui/sheet";

export default async function NewPriceListPage() {
  await pageContext("priceList.read", "product.price");
  return (
    <Sheet trail={[{ href: "/listas", label: "Listas de precios" }]} title="Nueva lista de precios">
      <PriceListForm />
    </Sheet>
  );
}
