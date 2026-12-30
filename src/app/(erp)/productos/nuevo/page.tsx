import { pageContext } from "@/core/context";
import { getCustomFields } from "@/core/custom-fields";
import { can } from "@/core/permissions";
import { ProductForm, productOptions } from "@/modules/products";
import { Sheet } from "@/ui/sheet";

export default async function NewProductPage() {
  const ctx = await pageContext("product.write");
  return (
    <Sheet trail={[{ href: "/productos", label: "Productos" }]} title="Nuevo producto">
      <ProductForm
        options={await productOptions(ctx)}
        customFields={await getCustomFields(ctx, "PRODUCT")}
        canPrice={can(ctx.permissions, "product.price")}
      />
    </Sheet>
  );
}
