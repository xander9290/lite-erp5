import "server-only";
import type { Tx } from "@/core/db";
import { UserError } from "@/core/errors";
import { Decimal } from "@/core/money";

export type NewMove = {
  productId: string;
  warehouseId: string;
  lotId: string | null;
  /** Positiva entra, negativa sale. */
  quantity: Decimal;
  /** Sin valor, toma el costo promedio. */
  unitCost?: Decimal | null;
};

/**
 * Bloquea productos y almacenes, y abre sus existencias para registrar movimientos.
 * Es la única puerta para mover existencias: aquí se revisan saldos y se calcula el costo.
 */
export async function openStock(
  tx: Tx,
  companyId: string,
  productIds: string[],
  warehouseIds: string[],
) {
  // En orden fijo, para que dos movimientos simultáneos no se bloqueen entre sí.
  await tx.$queryRaw`SELECT 1 FROM "Warehouse" WHERE "id" = ANY(${warehouseIds}) ORDER BY "id" FOR SHARE`;
  await tx.$queryRaw`SELECT 1 FROM "Product" WHERE "id" = ANY(${productIds}) ORDER BY "id" FOR UPDATE`;
  const [warehouses, products, sums] = await Promise.all([
    tx.warehouse.findMany({ where: { companyId, id: { in: warehouseIds } } }),
    tx.product.findMany({
      where: { companyId, id: { in: productIds } },
      include: { unit: true },
    }),
    tx.stockMove.groupBy({
      by: ["productId", "warehouseId", "lotId"],
      where: { companyId, productId: { in: productIds } },
      _sum: { quantity: true },
    }),
  ]);
  for (const id of warehouseIds) {
    const warehouse = warehouses.find((w) => w.id === id);
    if (!warehouse) throw new UserError("El almacén no existe.");
    if (!warehouse.active) throw new UserError(`${warehouse.name} está archivado.`);
  }

  const key = (...ids: (string | null)[]) => ids.join("/");
  const balances = new Map<string, Decimal>();
  const get = (k: string) => balances.get(k) ?? new Decimal(0);
  /** Cada movimiento cuenta en cuatro saldos: producto y lote, en total y por almacén. */
  const add = (m: Pick<NewMove, "productId" | "warehouseId" | "lotId">, quantity: Decimal) => {
    const keys = [key(m.productId), key(m.productId, m.warehouseId)];
    if (m.lotId) keys.push(key(m.productId, "lot", m.lotId), key(m.productId, m.warehouseId, m.lotId));
    for (const k of keys) balances.set(k, get(k).plus(quantity));
  };
  for (const s of sums) add(s, s._sum.quantity ?? new Decimal(0));

  const costs = new Map(products.map((p) => [p.id, p.cost]));
  const moves: (NewMove & { unitCost: Decimal })[] = [];

  return {
    products: new Map(products.map((p) => [p.id, p])),

    /** Existencia en un almacén; de un solo lote si se indica. */
    balance: (productId: string, warehouseId: string, lotId?: string | null) =>
      get(lotId ? key(productId, warehouseId, lotId) : key(productId, warehouseId)),

    /** `revalue` es falso cuando la mercancía solo cambia de almacén. */
    move(m: NewMove, revalue = true) {
      const product = products.find((p) => p.id === m.productId);
      const warehouse = warehouses.find((w) => w.id === m.warehouseId);
      if (!product || !warehouse) throw new Error("Movimiento fuera de lo que abrió openStock");
      const before = get(key(m.productId));
      const cost = costs.get(m.productId)!;
      const unitCost = m.unitCost ?? cost;
      add(m, m.quantity);

      const left = this.balance(m.productId, m.warehouseId, m.lotId);
      if (m.quantity.isNegative() && left.isNegative() && (m.lotId || !warehouse.allowNegative)) {
        const had = left.minus(m.quantity);
        const { symbol } = product.unit;
        throw new UserError(
          `${product.name}: en ${warehouse.name} hay ${had.toFixed()} ${symbol}${m.lotId ? " de ese lote o serie" : ""} y se necesitan ${m.quantity.abs().toFixed()}.`,
        );
      }
      if (product.tracking === "SERIAL" && get(key(m.productId, "lot", m.lotId)).greaterThan(1))
        throw new UserError(`${product.name}: esa serie ya está en existencia.`);

      if (revalue) {
        const after = before.plus(m.quantity);
        if (m.quantity.isPositive() && !before.isPositive()) costs.set(m.productId, unitCost);
        else if (after.isPositive()) {
          const average = before.times(cost).plus(m.quantity.times(unitCost)).dividedBy(after);
          // Cancelar una entrada cara puede dar un valor sin sentido; se queda el actual.
          if (!average.isNegative()) costs.set(m.productId, average);
        }
      }
      moves.push({ ...m, unitCost });
    },

    async save(documentId: string) {
      await tx.stockMove.createMany({ data: moves.map((m) => ({ ...m, companyId, documentId })) });
      for (const p of products) {
        const cost = costs.get(p.id)!.toDecimalPlaces(6);
        if (!cost.equals(p.cost)) await tx.product.update({ where: { id: p.id }, data: { cost } });
      }
    },
  };
}
