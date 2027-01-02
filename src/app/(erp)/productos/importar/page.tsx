import { pageContext } from "@/core/context";
import { ImportProducts, importTemplate } from "@/modules/products";
import { Sheet } from "@/ui/sheet";

export default async function ImportProductsPage() {
  const ctx = await pageContext("product.write");
  return (
    <Sheet trail={[{ href: "/productos", label: "Productos" }]} title="Importar productos">
      <ImportProducts template={await importTemplate(ctx)} />
    </Sheet>
  );
}
