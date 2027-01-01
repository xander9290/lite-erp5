import "server-only";
import type { Tx } from "@/core/db";
import { UserError } from "@/core/errors";
import { Decimal } from "@/core/money";
import { allocate } from "./locations";
import { reservedRows } from "./reserved";
import { transitRows } from "./transit";

export type NewMove = {
  productId: string;
  warehouseId: string;
  lotId: string | null;
  /** `null` es sin ubicación; sin valor, la decide el sistema. */
  locationId?: string | null;
  /** Positiva entra, negativa sale. */
  quantity: Decimal;
  /** Sin valor, toma el costo promedio. */
  unitCost?: Decimal | null;
};

type Place = Pick<NewMove, "productId" | "warehouseId" | "lotId">;

type MoveOptions = {
  /** Falso cuando la mercancía solo cambia de lugar. */
  revalue?: boolean;
  /** Sale a otra sucursal o llega de ella: en el camino sigue siendo de la empresa. */
  transit?: boolean;
  /** Dentro del mismo almacén: no cambia su existencia ni lo disponible. */
  internal?: boolean;
  /** Registra lo contado: no compensa el faltante que hubiera sin ubicación. */
  counted?: boolean;
  /** Si en la ubicación indicada no alcanza, toma lo que falte de las demás. */
  flexible?: boolean;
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
  /** Al surtir o contar no importa lo apartado: solo lo que hay. */
  ignoreReserved = false,
) {
  // En orden fijo, para que dos movimientos simultáneos no se bloqueen entre sí.
  await tx.$queryRaw`SELECT 1 FROM "Warehouse" WHERE "id" = ANY(${warehouseIds}) ORDER BY "id" FOR SHARE`;
  await tx.$queryRaw`SELECT 1 FROM "Product" WHERE "id" = ANY(${productIds}) ORDER BY "id" FOR UPDATE`;
  const [warehouses, products, sums, reserved, onTheWay, locations, usual] = await Promise.all([
    tx.warehouse.findMany({ where: { companyId, id: { in: warehouseIds } } }),
    tx.product.findMany({
      where: { companyId, id: { in: productIds } },
      include: { unit: true },
    }),
    tx.stockMove.groupBy({
      by: ["productId", "warehouseId", "lotId", "locationId"],
      where: { companyId, productId: { in: productIds } },
      _sum: { quantity: true },
    }),
    reservedRows(tx, companyId, productIds),
    transitRows(tx, companyId, productIds),
    tx.location.findMany({ where: { companyId, warehouseId: { in: warehouseIds } } }),
    tx.stockMinimum.findMany({
      where: { companyId, productId: { in: productIds }, location: { active: true } },
    }),
  ]);
  for (const id of warehouseIds) {
    const warehouse = warehouses.find((w) => w.id === id);
    if (!warehouse) throw new UserError("El almacén no existe.");
    if (!warehouse.active) throw new UserError(`${warehouse.name} está archivado.`);
  }

  const key = (...ids: (string | null)[]) => ids.join("/");
  const balances = new Map<string, Decimal>();
  const held = new Map<string, Decimal>();
  const get = (k: string, from = balances) => from.get(k) ?? new Decimal(0);
  const place = ({ productId, warehouseId, lotId }: Place) =>
    lotId ? key(productId, warehouseId, lotId) : key(productId, warehouseId);
  const count = (keys: string[], quantity: Decimal, to: typeof balances) => {
    for (const k of keys) to.set(k, get(k, to).plus(quantity));
  };
  const inCompany = ({ productId, lotId }: Omit<Place, "warehouseId">) =>
    lotId ? [key(productId), key(productId, "lot", lotId)] : [key(productId)];
  const inWarehouse = (m: Place) =>
    m.lotId ? [key(m.productId, m.warehouseId), place(m)] : [place(m)];
  /** Cada movimiento cuenta en cuatro saldos: producto y lote, en total y por almacén. */
  const add = (m: Place, quantity: Decimal, to = balances) =>
    count([...inCompany(m), ...inWarehouse(m)], quantity, to);
  /** Lo que hay en cada ubicación (`null`, sin ubicación) por producto, almacén y lote. */
  const spots = new Map<string, Map<string | null, Decimal>>();
  const spotsOf = (m: Place) => {
    const k = place(m);
    if (!spots.has(k)) spots.set(k, new Map());
    return spots.get(k)!;
  };
  for (const s of sums) {
    const quantity = s._sum.quantity ?? new Decimal(0);
    add(s, quantity);
    spotsOf(s).set(s.locationId, quantity);
  }
  for (const r of reserved) add(r, r.quantity, held);
  for (const t of onTheWay) count(inCompany(t), t.quantity, balances);

  const find = (m: Place) => {
    const product = products.find((p) => p.id === m.productId);
    const warehouse = warehouses.find((w) => w.id === m.warehouseId);
    if (!product || !warehouse) throw new Error("Movimiento fuera de lo que abrió openStock");
    return { product, warehouse };
  };
  /** Comprueba que alcance para sacar o apartar `quantity`, antes de contarla. */
  const check = (m: Place, quantity: Decimal) => {
    const { product, warehouse } = find(m);
    if (!m.lotId && warehouse.allowNegative) return;
    const balance = get(place(m));
    const taken = ignoreReserved ? new Decimal(0) : get(place(m), held);
    if (balance.minus(taken).greaterThanOrEqualTo(quantity)) return;
    const amount = `${balance.toFixed()} ${product.unit.symbol}`;
    throw new UserError(
      `${product.name}: en ${warehouse.name} hay ${amount}${m.lotId ? " de ese lote o serie" : ""}${taken.isZero() ? "" : `, con ${taken.toFixed()} para otras ventas,`} y se necesitan ${quantity.toFixed()}.`,
    );
  };

  /**
   * Reparte una cantidad entre ubicaciones. Lo que entra sin indicarla va a la habitual; lo que
   * sale se toma en el orden del almacén. Una ubicación nunca queda en negativo: el faltante se
   * anota sin ubicación, y lo primero que entra lo cubre.
   */
  function split(m: NewMove, { internal, counted, flexible }: MoveOptions) {
    const { product, warehouse } = find(m);
    const spot = spotsOf(m);
    const at = (id: string | null) => spot.get(id) ?? new Decimal(0);
    const zero = new Decimal(0);
    const parts: { locationId: string | null; quantity: Decimal }[] = [];
    let left = m.quantity.abs();
    const take = (locationId: string | null, amount: Decimal) => {
      if (!amount.greaterThan(0)) return;
      const quantity = m.quantity.isNegative() ? amount.negated() : amount;
      spot.set(locationId, at(locationId).plus(quantity));
      parts.push({ locationId, quantity });
      left = left.minus(amount);
    };

    let chosen = m.locationId;
    const location = locations.find((l) => l.id === chosen && l.warehouseId === warehouse.id);
    if (chosen && !location) throw new UserError(`La ubicación no es de ${warehouse.name}.`);
    if (location && !location.active && m.quantity.isPositive()) {
      if (!flexible) throw new UserError(`La ubicación ${location.code} está archivada.`);
      chosen = null;
    }

    if (m.quantity.isPositive()) {
      if (!internal && !counted && !flexible)
        take(null, Decimal.min(left, Decimal.max(at(null).negated(), zero)));
      if (chosen === undefined) {
        chosen = warehouse.usesLocations
          ? usual.find((u) => u.productId === m.productId && u.warehouseId === warehouse.id)
              ?.locationId
          : null;
      }
      take(chosen ?? null, left);
      return parts;
    }
    if (chosen !== undefined) {
      const there = Decimal.max(at(chosen), zero);
      // El faltante que el almacén permite se anota sin ubicación.
      if (chosen === null && warehouse.allowNegative && !internal && !m.lotId) {
        take(null, left);
        return parts;
      }
      if (!flexible && there.lessThan(left))
        throw new UserError(
          `${product.name}: ${location ? `en ${location.code}` : "sin ubicación"} hay ${there.toFixed()} ${product.unit.symbol}${m.lotId ? " de ese lote o serie" : ""} y se necesitan ${left.toFixed()}.`,
        );
      take(chosen, Decimal.min(left, there));
    }
    const code = (id: string) => locations.find((l) => l.id === id)!.code;
    for (const part of allocate(spot, left, code)) take(part.locationId, part.quantity);
    return parts;
  }

  const costs = new Map(products.map((p) => [p.id, p.cost]));
  const moves: (NewMove & { unitCost: Decimal; locationId: string | null })[] = [];

  return {
    products: new Map(products.map((p) => [p.id, p])),

    /** Existencia en un almacén; de un solo lote si se indica. */
    balance: (productId: string, warehouseId: string, lotId: string | null = null) =>
      get(place({ productId, warehouseId, lotId })),

    /** Lo que hay en una ubicación; `null`, lo que no tiene. */
    at: (m: Place, locationId: string | null) => spotsOf(m).get(locationId) ?? new Decimal(0),

    usesLocations: (warehouseId: string) =>
      warehouses.some((w) => w.id === warehouseId && w.usesLocations),

    reserved: (productId: string, warehouseId: string) => get(key(productId, warehouseId), held),

    /** Comprueba que alcance y lo cuenta como apartado para las líneas que siguen. */
    hold(m: Place, quantity: Decimal) {
      check(m, quantity);
      add(m, quantity, held);
    },

    move(m: NewMove, options: MoveOptions = {}) {
      const { revalue = true, internal, transit } = options;
      const { product } = find(m);
      const before = get(key(m.productId));
      const cost = costs.get(m.productId)!;
      const unitCost = m.unitCost ?? cost;
      if (m.quantity.isNegative() && !internal) check(m, m.quantity.abs());
      if (transit) count(inWarehouse(m), m.quantity, balances);
      else add(m, m.quantity);
      if (product.tracking === "SERIAL" && get(key(m.productId, "lot", m.lotId)).greaterThan(1))
        throw new UserError(`${product.name}: esa serie ya está en existencia.`);

      if (revalue) {
        const after = before.plus(m.quantity);
        // `isPositive` también acepta el cero; agotado, conserva su último costo.
        if (m.quantity.isPositive() && !before.greaterThan(0)) costs.set(m.productId, unitCost);
        else if (after.greaterThan(0)) {
          const average = before.times(cost).plus(m.quantity.times(unitCost)).dividedBy(after);
          // Cancelar una entrada cara puede dar un valor sin sentido; se queda el actual.
          if (!average.isNegative()) costs.set(m.productId, average);
        }
      }
      for (const part of split(m, options)) moves.push({ ...m, ...part, unitCost });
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
