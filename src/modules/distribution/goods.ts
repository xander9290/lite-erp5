import type { Prisma } from "@/generated/prisma/client";

/** Las líneas con mercancía de un pedido. */
export const orderGoods = {
  where: { movesStock: true },
  orderBy: { position: "asc" },
  include: {
    returns: { where: { return: { cancelledAt: null } } },
    product: { select: { unit: { select: { allowsDecimals: true } } } },
  },
} satisfies Prisma.Sale$linesArgs;

export type OrderLine = Prisma.SaleLineGetPayload<typeof orderGoods>;

/** Lo que queda de cada línea sin lo que ya se devolvió. */
export const pending = <L extends OrderLine>(lines: L[]) =>
  lines
    .map((l) => ({ ...l, left: l.returns.reduce((n, r) => n.minus(r.quantity), l.quantity) }))
    .filter((l) => l.left.greaterThan(0));
