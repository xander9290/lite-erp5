import { Decimal } from "@/core/money";

/** Orden en que se recorre el almacén: A-2 va antes que A-10. */
export const byCode = new Intl.Collator("es", { numeric: true }).compare;

type Part = { locationId: string | null; quantity: Decimal };

/** De dónde tomar `quantity`, en el orden del almacén; lo que falte, sin ubicación (`null`). */
export function allocate(
  spots: Map<string | null, Decimal>,
  quantity: Decimal,
  code: (locationId: string) => string,
): Part[] {
  const parts: Part[] = [];
  let left = quantity;
  const stocked = [...spots]
    .flatMap(([id, n]) => (id && n.greaterThan(0) ? [{ id, n }] : []))
    .sort((a, b) => byCode(code(a.id), code(b.id)));
  for (const { id, n } of stocked) {
    const amount = Decimal.min(left, n);
    if (amount.greaterThan(0)) parts.push({ locationId: id, quantity: amount });
    left = left.minus(amount);
  }
  return left.greaterThan(0) ? [...parts, { locationId: null, quantity: left }] : parts;
}
