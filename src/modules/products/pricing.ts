import { Decimal } from "@/core/money";

type TaxRate = { rate: Decimal | string; kind: "TRANSFER" | "WITHHOLDING" };

/** Precio más traslados menos retenciones, a 2 decimales. */
export function priceWithTaxes(price: Decimal | string, taxes: TaxRate[]) {
  const percent = taxes.reduce(
    (sum, t) => (t.kind === "TRANSFER" ? sum.plus(t.rate) : sum.minus(t.rate)),
    new Decimal(0),
  );
  return new Decimal(price).times(percent.div(100).plus(1)).toDecimalPlaces(2);
}
