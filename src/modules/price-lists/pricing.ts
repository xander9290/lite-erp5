import { Decimal } from "@/core/money";

type Tier = { minQuantity: Decimal; price: Decimal };

/**
 * Precio de un producto en una lista, en este orden: precio fijo con la mayor cantidad
 * mínima alcanzada, precio base menos el descuento de la lista, o precio base.
 */
export function listPrice(
  base: Decimal,
  list: { discount: Decimal; tiers: Tier[] },
  quantity: Decimal | number,
) {
  const tier = list.tiers
    .filter((t) => t.minQuantity.lte(quantity))
    .sort((a, b) => b.minQuantity.comparedTo(a.minQuantity))[0];
  if (tier) return tier.price;
  return base.times(new Decimal(100).minus(list.discount)).div(100).toDecimalPlaces(4);
}

/** Sube o baja un porcentaje a 2 decimales, o a los que ya tuviera el precio si son más. */
export const adjustPrice = (price: Decimal, percent: string) =>
  price
    .times(new Decimal(100).plus(percent))
    .div(100)
    .toDecimalPlaces(Math.max(2, price.decimalPlaces()));
