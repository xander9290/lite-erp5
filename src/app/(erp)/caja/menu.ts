import type { Ctx } from "@/core/context";
import { menuButtons } from "@/modules/products";
import { saleProducts } from "@/modules/sales";

/** Botones para vender en un restaurante, con los precios y modificadores de sus productos. */
export async function restaurantMenu(ctx: Ctx, branchId: string) {
  const buttons = await menuButtons(ctx, branchId);
  const ids = buttons.products.map((p) => p.id);
  return { buttons, products: await saleProducts(ctx, ids) };
}
