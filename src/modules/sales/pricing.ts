import { lineAmounts, typedNumber, type TaxRate } from "@/core/amounts";
import { Decimal } from "@/core/money";

/** Datos de un producto para calcular una venta, iguales en servidor y navegador. */
export type PricedProduct = {
  id: string;
  prices: { source: string; name: string; tiers: { minQuantity: string; price: string }[] }[];
  taxes: TaxRate[];
};

type Line = {
  productId: string;
  quantity: string;
  /** "base", "manual" o el id de una lista. */
  source: string;
  unitPrice: string;
  discount: string;
};

/**
 * Calcula cada línea. El precio por volumen cuenta la suma del producto en toda la venta.
 * Una línea sin producto o con un precio que ya no existe queda como `undefined`.
 */
export function priceLines(lines: Line[], products: Map<string, PricedProduct>) {
  const volume = new Map<string, Decimal>();
  for (const l of lines)
    volume.set(l.productId, (volume.get(l.productId) ?? new Decimal(0)).plus(typedNumber(l.quantity)));

  return lines.map((line) => {
    const product = products.get(line.productId);
    const option = product?.prices.find((p) => p.source === line.source);
    if (!product || (!option && line.source !== "manual")) return undefined;
    const tier = option?.tiers.find((t) => volume.get(product.id)!.gte(t.minQuantity));
    const unitPrice = tier ? new Decimal(tier.price) : typedNumber(line.unitPrice);
    return {
      sourceName: option?.name ?? "Precio libre",
      unitPrice,
      ...lineAmounts(unitPrice, line.discount, line.quantity, product.taxes),
    };
  });
}
