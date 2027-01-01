import { Decimal } from "./money";

export type TaxRate = { name: string; rate: string; kind: "TRANSFER" | "WITHHOLDING" };

/** Número escrito en un campo; lo que aún no es válido cuenta como cero. */
export const typedNumber = (text: string) =>
  new Decimal(/^\d+(\.\d+)?$/.test(text.trim()) ? text.trim() : 0);

/** Importes de una línea de venta o compra; las retenciones son negativas. */
export function lineAmounts(price: Decimal, discount: string, quantity: string, rates: TaxRate[]) {
  const netPrice = price.times(new Decimal(100).minus(typedNumber(discount))).div(100);
  const exact = netPrice.times(typedNumber(quantity));
  const subtotal = exact.toDecimalPlaces(2);
  const taxes = rates.map((t) => {
    // Sobre el importe sin redondear: si no, algo de $75 con impuestos se cobraría en $75.01.
    const amount = exact.times(t.rate).div(100).toDecimalPlaces(2);
    return { name: t.name, amount: t.kind === "TRANSFER" ? amount : amount.negated() };
  });
  const total = taxes.reduce((sum, t) => sum.plus(t.amount), subtotal);
  return { netPrice, subtotal, taxes, total };
}

export type LineAmounts = {
  subtotal: Decimal;
  taxes: { name: string; amount: Decimal | string }[];
  total: Decimal;
};

/** Suma del documento, con cada impuesto por separado. */
export function sumLines(lines: (LineAmounts | undefined)[]) {
  const taxes = new Map<string, Decimal>();
  let subtotal = new Decimal(0);
  let total = new Decimal(0);
  for (const line of lines) {
    if (!line) continue;
    subtotal = subtotal.plus(line.subtotal);
    total = total.plus(line.total);
    for (const t of line.taxes)
      taxes.set(t.name, (taxes.get(t.name) ?? new Decimal(0)).plus(t.amount));
  }
  return { subtotal, taxes: [...taxes].map(([name, amount]) => ({ name, amount })), total };
}
