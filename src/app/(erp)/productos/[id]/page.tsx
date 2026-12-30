import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getCustomFields } from "@/core/custom-fields";
import { can } from "@/core/permissions";
import { formatMoney } from "@/core/money";
import { productPrices } from "@/modules/price-lists";
import { getProduct, ProductForm, productOptions } from "@/modules/products";
import { Sheet } from "@/ui/sheet";

export default async function ProductPage({ params }: PageProps<"/productos/[id]">) {
  const ctx = await pageContext("product.read");
  const { id } = await params;
  const product = await getProduct(ctx, id);
  if (!product) notFound();
  const prices = can(ctx.permissions, "priceList.read") ? await productPrices(ctx, id) : [];
  return (
    <>
    <Sheet trail={[{ href: "/productos", label: "Productos" }]} title={product.name}
      action={
        product.type === "GOOD" &&
        can(ctx.permissions, "stock.read") && { href: `/existencias/${id}`, label: "Existencias" }
      }>
      <ProductForm
        id={id}
        product={product}
        options={await productOptions(ctx, product)}
        customFields={await getCustomFields(ctx, "PRODUCT")}
        canPrice={can(ctx.permissions, "product.price")}
        readOnly={!can(ctx.permissions, "product.write")}
      />
    </Sheet>
      {prices.length > 1 && (
        <Sheet title="Precio en cada lista, por una unidad">
          <table className="table table-sm">
            <tbody>
              {prices.map((p) => (
                <tr key={p.name}>
                  <td className="px-4">{p.name}</td>
                  <td className="px-4 text-right tabular-nums">{formatMoney(p.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Sheet>
      )}
    </>
  );
}
