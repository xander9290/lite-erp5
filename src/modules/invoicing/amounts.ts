import { sumLines, typedNumber, type LineAmounts } from "@/core/amounts";
import { Decimal } from "@/core/money";

type ReceivedLine = {
  quantity: Decimal;
  unitCost: Decimal;
  returns: { quantity: Decimal }[];
  purchaseLine: { id: string; subtotal: Decimal; taxes: unknown };
};

/** Valor de una cantidad de lo recibido, con los impuestos de su compra en proporción. */
function lineValue({ unitCost, purchaseLine }: ReceivedLine, quantity: Decimal): LineAmounts {
  const subtotal = quantity.times(unitCost).toDecimalPlaces(2);
  const { subtotal: ordered } = purchaseLine;
  const taxes = (purchaseLine.taxes as { name: string; amount: string }[]).map((t) => ({
    name: t.name,
    amount: ordered.isZero()
      ? new Decimal(0)
      : subtotal.times(t.amount).div(ordered).toDecimalPlaces(2),
  }));
  return { subtotal, taxes, total: taxes.reduce((sum, t) => sum.plus(t.amount), subtotal) };
}

/** Lo que el proveedor debería facturar: lo recibido menos lo devuelto. */
export function receivedAmounts(lines: ReceivedLine[]) {
  // Las series de un mismo producto se suman antes de redondear.
  const groups = new Map<string, ReceivedLine>();
  for (const line of lines) {
    const key = `${line.purchaseLine.id}/${line.unitCost.toFixed()}`;
    const left = line.returns.reduce((sum, r) => sum.minus(r.quantity), line.quantity);
    const group = groups.get(key);
    groups.set(key, { ...line, quantity: left.plus(group?.quantity ?? 0) });
  }
  return sumLines([...groups.values()].map((l) => lineValue(l, l.quantity)));
}

/** Lo que vale lo devuelto. */
export const returnedAmount = (lines: ReceivedLine[]) =>
  sumLines(
    lines.map((l) =>
      lineValue(
        l,
        l.returns.reduce((sum, r) => sum.plus(r.quantity), new Decimal(0)),
      ),
    ),
  ).total;

/** Total de un pago: los importes de facturas con saldo a favor restan. */
export const paymentTotal = (
  invoices: { id: string; credit: boolean }[],
  amounts: Record<string, string | undefined>,
) =>
  invoices.reduce((sum, i) => {
    const amount = typedNumber(amounts[i.id] ?? "");
    return i.credit ? sum.minus(amount) : sum.plus(amount);
  }, new Decimal(0));
