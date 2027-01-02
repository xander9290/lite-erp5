import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getCustomFields } from "@/core/custom-fields";
import { can } from "@/core/permissions";
import { copyProduct, getProduct, ProductForm, productOptions } from "@/modules/products";
import { Sheet } from "@/ui/sheet";

/** Con `?desde=<id>` parte de una copia de ese producto. */
export default async function NewProductPage({ searchParams }: PageProps<"/productos/nuevo">) {
  const ctx = await pageContext("product.write");
  const { desde } = await searchParams;
  const source = typeof desde === "string" ? await getProduct(ctx, desde) : undefined;
  if (source === null) notFound();
  const options = await productOptions(ctx);
  const canPrice = can(ctx.permissions, "product.price");
  return (
    <Sheet trail={[{ href: "/productos", label: "Productos" }]} title="Nuevo producto">
      <ProductForm
        product={source && copyProduct(source, options, canPrice)}
        options={options}
        customFields={await getCustomFields(ctx, "PRODUCT")}
        canPrice={canPrice}
      />
    </Sheet>
  );
}
