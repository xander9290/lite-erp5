import { lineAmounts, typedNumber, type TaxRate } from "@/core/amounts";
import { decimalText } from "@/core/money";

/** Datos de un producto para capturar una compra. */
export type PurchasedProduct = {
  id: string;
  symbol: string;
  /** Su unidad admite fracciones. */
  decimals: boolean;
  /** Unidad propia del producto y sus equivalencias. */
  unitName: string;
  units: { name: string; factor: string }[];
  taxes: TaxRate[];
  /** Último costo del proveedor, o el promedio, por unidad del producto. */
  lastCost: string | null;
};

type Line = {
  unitName: string;
  quantity: string;
  unitCost: string;
  discount: string;
};

/** Vacío es la unidad propia del producto. `undefined` si la equivalencia ya no existe. */
export const unitFactor = (product: Pick<PurchasedProduct, "units">, unitName: string) =>
  unitName ? product.units.find((u) => u.name === unitName)?.factor : "1";

export const purchaseAmounts = (line: Line, product: Pick<PurchasedProduct, "taxes">) =>
  lineAmounts(typedNumber(line.unitCost), line.discount, line.quantity, product.taxes);

/** Costo que se propone en la unidad elegida. */
export function proposedCost(product: PurchasedProduct | undefined, unitName: string) {
  const factor = product && unitFactor(product, unitName);
  if (!factor || !product.lastCost) return "";
  return decimalText(typedNumber(product.lastCost).times(factor).toDecimalPlaces(4));
}
