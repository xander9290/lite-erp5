import { ChefHat } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getCustomFields } from "@/core/custom-fields";
import { can } from "@/core/permissions";
import { getProductLocations, getProductStock } from "@/modules/inventory";
import { ProductPricesButton, productPrices } from "@/modules/price-lists";
import { getProduct, ProductForm, productOptions } from "@/modules/products";
import { countPurchases } from "@/modules/purchases";
import { countSales } from "@/modules/sales";
import { Related } from "@/ui/related";
import { HistoryButton } from "@/modules/admin";
import { Sheet } from "@/ui/sheet";

export default async function ProductPage({ params }: PageProps<"/productos/[id]">) {
  const ctx = await pageContext("product.read");
  const { id } = await params;
  const product = await getProduct(ctx, id);
  if (!product) notFound();
  const canPrice = can(ctx.permissions, "product.price");
  const stock = can(ctx.permissions, "stock.read") ? await getProductStock(ctx, id) : null;
  const located = stock && (await getProductLocations(ctx, id));
  return (
    <Sheet
      create={can(ctx.permissions, "product.write") && "/productos/nuevo"}
      duplicate={can(ctx.permissions, "product.write") && `/productos/nuevo?desde=${id}`}
      trail={[{ href: "/productos", label: "Productos" }]}
      title={product.name}
      more={can(ctx.permissions, "audit.read") && <HistoryButton entity="product" id={id} />}
      tools={
        <>
          {product.type === "GOOD" &&
            product.active &&
            !!product.ingredients?.length &&
            can(ctx.permissions, "stock.confirm") && (
              <Link
                href={`/movimientos/preparar?producto=${id}`}
                className="btn btn-secondary btn-sm"
              >
                <ChefHat size={15} aria-hidden="true" />
                Preparar
              </Link>
            )}
          {can(ctx.permissions, "priceList.read") && (
            <ProductPricesButton
              productId={id}
              name={product.name}
              prices={await productPrices(ctx, id)}
              canEdit={canPrice}
            />
          )}
        </>
      }
      status={
        <Related
          items={[
            stock && {
              href: `/existencias/${id}`,
              label: "Existencias",
              count: stock.total.quantity,
            },
            located && {
              href: `/productos/${id}/ubicaciones`,
              label: "Ubicaciones",
              count: located.rows.filter((r) => r.code).length,
            },
            can(ctx.permissions, "sale.read") && {
              href: `/ventas?producto=${id}`,
              label: "Ventas",
              count: await countSales(ctx, { productId: id }),
            },
            can(ctx.permissions, "purchase.read") && {
              href: `/compras?producto=${id}`,
              label: "Compras",
              count: await countPurchases(ctx, { productId: id }),
            },
          ]}
        />
      }
    >
      <ProductForm
        id={id}
        product={product}
        options={await productOptions(ctx, product, id)}
        customFields={await getCustomFields(ctx, "PRODUCT")}
        canPrice={canPrice}
        readOnly={!can(ctx.permissions, "product.write")}
      />
    </Sheet>
  );
}
