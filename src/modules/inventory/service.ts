import "server-only";
import { audit } from "@/core/audit";
import { assertBranch, assertWarehouse } from "@/core/branch";
import type { Ctx } from "@/core/context";
import { db, type Tx } from "@/core/db";
import { dateLabel, dateText } from "@/core/dates";
import { ConfirmError, UserError } from "@/core/errors";
import { Decimal } from "@/core/money";
import { can } from "@/core/permissions";
import { documentFolio } from "@/core/sequence";
import {
  MAX_LOCATIONS,
  typeInfo,
  type DocumentInput,
  type LocationInput,
  type MinimumsInput,
  type PrepareInput,
  type ReceiveInput,
  type RelocateInput,
  type WarehouseInput,
} from "./schemas";
import { openStock } from "./stock";
import { carriedBy, onRoute, unreceived } from "./carried";
import { pendingOf } from "./transit";

/** Un documento puede traer cientos de líneas. */
const LONG = { timeout: 30_000 };

export function saveWarehouse(ctx: Ctx, id: string | null, input: WarehouseInput) {
  const { companyId } = ctx;
  const { locations, ...data } = input;
  return db.$transaction(async (tx) => {
    const branch = { id: input.branchId, companyId, active: true };
    if (input.active && !(await tx.branch.count({ where: branch })))
      throw new UserError("La sucursal no existe o está archivada.");
    if (id) await tx.$queryRaw`SELECT 1 FROM "Warehouse" WHERE "id" = ${id} FOR UPDATE`;
    if (id && !input.active) {
      const stock = await tx.stockMove.groupBy({
        by: ["productId"],
        where: { companyId, warehouseId: id },
        having: { quantity: { _sum: { not: 0 } } },
      });
      if (stock.length)
        throw new UserError(`Tiene existencias de ${stock.length} productos. Traspásalas antes.`);
      const ends = [{ warehouseId: id }, { toWarehouseId: id }];
      if (await tx.stockDocument.count({ where: { companyId, status: "SENT", OR: ends } }))
        throw new UserError("Tiene traspasos en tránsito. Recíbelos o cancélalos antes.");
      if (await tx.sale.count({ where: { companyId, warehouseId: id, stage: "TO_PICK" } }))
        throw new UserError("Tiene pedidos por surtir. Súrtelos o cancélalos antes.");
      if (!(await tx.warehouse.count({ where: { companyId, active: true, NOT: { id } } })))
        throw new UserError("Debe quedar al menos un almacén activo.");
    }
    const warehouse = id
      ? await tx.warehouse.update({ where: { id, companyId }, data })
      : await tx.warehouse.create({ data: { ...data, companyId } });
    await saveLocations(tx, companyId, warehouse.id, locations);
    await audit(tx, ctx, id ? "update" : "create", "warehouse", warehouse.id, input);
    return warehouse;
  }, LONG);
}

/** Deja en un almacén ya bloqueado las ubicaciones indicadas. */
async function saveLocations(
  tx: Tx,
  companyId: string,
  warehouseId: string,
  input: WarehouseInput["locations"],
) {
  const where = { companyId, warehouseId };
  const current = await tx.location.findMany({ where });
  const gone = current.filter((c) => !input.some((l) => l.id === c.id));
  const used = await tx.location.findFirst({
    where: {
      id: { in: gone.map((l) => l.id) },
      OR: [
        { moves: { some: {} } },
        { linesFrom: { some: {} } },
        { linesTo: { some: {} } },
        { usualFor: { some: {} } },
      ],
    },
  });
  if (used)
    throw new UserError(`La ubicación ${used.code} ya se usó. Desactívala en lugar de quitarla.`);
  const archived = input.filter((l) => l.id && !l.active).map((l) => l.id);
  const [stocked] = await tx.stockMove.groupBy({
    by: ["locationId"],
    where: { ...where, locationId: { in: archived } },
    having: { quantity: { _sum: { not: 0 } } },
  });
  if (stocked) {
    const { code } = current.find((l) => l.id === stocked.locationId)!;
    throw new UserError(`La ubicación ${code} tiene existencias. Muévelas antes de archivarla.`);
  }
  await tx.location.deleteMany({ where: { id: { in: gone.map((l) => l.id) } } });
  for (const { id, ...data } of input.filter((l) => l.id)) {
    const before = current.find((l) => l.id === id);
    if (!before) throw new UserError("Una ubicación ya no existe. Recarga la página.");
    if (Object.entries(data).some(([k, v]) => before[k as keyof typeof data] !== v))
      await tx.location.update({ where: { id }, data });
  }
  await tx.location.createMany({
    data: input
      .filter((l) => !l.id)
      .map(({ code, description, active }) => ({ ...where, code, description, active })),
  });
}

/** Crea o cambia una sola ubicación. La que ya existe no cambia de almacén. */
export function saveLocation(ctx: Ctx, id: string | null, input: LocationInput) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const before = id && (await tx.location.findFirst({ where: { id, companyId } }));
    if (id && !before) throw new UserError("La ubicación no existe.");
    const warehouseId = before ? before.warehouseId : input.warehouseId;
    await tx.$queryRaw`SELECT 1 FROM "Warehouse" WHERE "id" = ${warehouseId} FOR UPDATE`;
    if (!(await tx.warehouse.count({ where: { id: warehouseId, companyId, usesLocations: true } })))
      throw new UserError("El almacén no existe o no usa ubicaciones.");
    const { code, description, active } = input;
    const others = (await tx.location.findMany({ where: { warehouseId } })).filter(
      (l) => l.id !== id,
    );
    if (others.some((l) => l.code === code))
      throw new UserError(`Ese almacén ya tiene una ubicación ${code}.`);
    if (others.length >= MAX_LOCATIONS)
      throw new UserError(`Un almacén admite hasta ${MAX_LOCATIONS} ubicaciones.`);
    await saveLocations(tx, companyId, warehouseId, [
      ...others.map(({ id, code, description, active }) => ({ id, code, description, active })),
      { id: id ?? "", code, description, active },
    ]);
    const location = await tx.location.findUniqueOrThrow({
      where: { warehouseId_code: { warehouseId, code } },
    });
    await audit(tx, ctx, id ? "update" : "create", "location", location.id, {
      ...input,
      warehouseId,
    });
    return location;
  });
}

/** Las ubicaciones elegidas deben existir, estar activas y ser de su almacén. */
async function checkLocations(
  tx: Tx,
  companyId: string,
  chosen: { warehouseId: string; locationId: string }[],
) {
  const rows = chosen.filter((c) => c.locationId);
  const found = await tx.location.findMany({
    where: { companyId, active: true, id: { in: rows.map((c) => c.locationId) } },
  });
  if (rows.some((c) => found.find((l) => l.id === c.locationId)?.warehouseId !== c.warehouseId))
    throw new UserError("Una ubicación no es de ese almacén o está archivada.");
}

type Line = { productId: string; quantity: Decimal | string; lotCode: string | null };
type Product = {
  name: string;
  type: string;
  active: boolean;
  tracking: string;
  unit: { name: string; allowsDecimals: boolean };
};

/** Lo que cada línea debe cumplir según su producto, al guardar y otra vez al confirmar. */
function checkLines(lines: Line[], products: Map<string, Product>, allowArchived = false) {
  for (const { productId, quantity, lotCode } of lines) {
    const p = products.get(productId);
    if (!p) throw new UserError("Un producto no existe.");
    if (!p.active && !allowArchived) throw new UserError(`${p.name} está archivado.`);
    if (p.type !== "GOOD") throw new UserError(`${p.name} es un servicio y no lleva existencias.`);
    const amount = new Decimal(quantity);
    if (!p.unit.allowsDecimals && !amount.isInteger())
      throw new UserError(`${p.name}: ${p.unit.name} solo permite cantidades enteras.`);
    if (p.tracking === "NONE" && lotCode)
      throw new UserError(`${p.name} no lleva lotes ni series.`);
    if (p.tracking !== "NONE" && !lotCode)
      throw new UserError(
        `${p.name}: escribe ${p.tracking === "LOT" ? "el lote" : "el número de serie"}.`,
      );
    if (p.tracking === "SERIAL" && amount.greaterThan(1))
      throw new UserError(`${p.name}: cada número de serie es una sola pieza.`);
  }
}

type Document = Awaited<ReturnType<typeof lockDocument>>;

async function lockDocument(tx: Tx, companyId: string, id: string) {
  await tx.$queryRaw`SELECT 1 FROM "StockDocument" WHERE "id" = ${id} FOR UPDATE`;
  const document = await tx.stockDocument.findFirst({
    where: { id, companyId },
    include: { lines: { orderBy: { position: "asc" } } },
  });
  if (!document) throw new UserError("El movimiento no existe.");
  return document;
}

export function saveDocument(ctx: Ctx, id: string | null, input: DocumentInput) {
  const { companyId } = ctx;
  const { type, warehouseId, reason, lines } = input;
  const toWarehouseId = type === "TRANSFER" ? input.toWarehouseId : null;
  return db.$transaction(async (tx) => {
    const current = id ? await lockDocument(tx, companyId, id) : null;
    if (current && current.status !== "DRAFT")
      throw new UserError("Solo se puede editar un borrador.");
    if (current && current.type !== type) throw new UserError("El tipo no se puede cambiar.");

    await assertWarehouse(tx, ctx, warehouseId, current?.warehouseId);
    // Un traspaso puede entrar a cualquier sucursal.
    const target = { id: toWarehouseId ?? "", companyId, active: true };
    if (toWarehouseId && !(await tx.warehouse.count({ where: target })))
      throw new UserError("El almacén que recibe no existe o está archivado.");
    const products = await tx.product.findMany({
      where: { companyId, id: { in: lines.map((l) => l.productId) } },
      include: { unit: true },
    });
    checkLines(lines, new Map(products.map((p) => [p.id, p])));
    await checkLocations(tx, companyId, [
      ...lines.map((l) => ({ warehouseId, locationId: l.locationId })),
      ...(toWarehouseId
        ? lines.map((l) => ({ warehouseId: toWarehouseId, locationId: l.toLocationId }))
        : []),
    ]);

    // Sin permiso de costos no los ve: se conservan los que ya tenía la línea.
    const canCost = can(ctx.permissions, "stock.cost");
    const kept = [...(current?.lines ?? [])];
    const costOf = (line: DocumentInput["lines"][number]) => {
      if (type !== "IN") return null;
      if (canCost) return line.unitCost || null;
      const i = kept.findIndex(
        (k) => k.productId === line.productId && (k.lotCode ?? "") === line.lotCode,
      );
      return i < 0 ? null : kept.splice(i, 1)[0].unitCost;
    };

    const data = { warehouseId, toWarehouseId, reason };
    const document = id
      ? await tx.stockDocument.update({ where: { id, companyId }, data })
      : await tx.stockDocument.create({
          data: {
            ...data,
            companyId,
            type,
            folio: await documentFolio(
              tx,
              companyId,
              `stock.${type}`,
              typeInfo(type).folio,
              warehouseId,
            ),
          },
        });
    await tx.stockDocumentLine.deleteMany({ where: { documentId: document.id } });
    await tx.stockDocumentLine.createMany({
      data: lines.map((line, position) => ({
        companyId,
        documentId: document.id,
        position,
        productId: line.productId,
        quantity: line.quantity,
        lotCode: line.lotCode || null,
        expiresAt: line.lotCode && line.expiresAt ? new Date(line.expiresAt) : null,
        unitCost: costOf(line),
        locationId: line.locationId || null,
        toLocationId: (toWarehouseId && line.toLocationId) || null,
      })),
    });
    await audit(tx, ctx, id ? "update" : "create", "stockDocument", document.id, {
      folio: document.folio,
      ...data,
      // Sin costos: la auditoría la ve quien quizá no tiene ese permiso.
      lines: lines.map(({ productId, quantity, lotCode }) => ({ productId, quantity, lotCode })),
    });
    return document;
  }, LONG);
}

export function confirmDocument(ctx: Ctx, id: string, confirmed = false) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const doc = await lockDocument(tx, companyId, id);
    if (doc.status !== "DRAFT") throw new UserError("Este movimiento ya no es un borrador.");
    const branchId = await assertBranch(tx, ctx, doc.warehouseId);
    // A otra sucursal solo sale: entra cuando allá lo reciben.
    const away = { id: doc.toWarehouseId ?? "", companyId, NOT: { branchId } };
    const transit = !!(await tx.warehouse.count({ where: away }));
    const { free, loose, stock } = await register(tx, doc, { transit });
    const warnings = free ? ["Hay productos que entrarán con costo cero."] : [];
    if (doc.type === "ADJUST") {
      const products = [...new Set(doc.lines.map((l) => l.productId))];
      const short = products.filter((p) =>
        stock.balance(p, doc.warehouseId).lessThan(stock.reserved(p, doc.warehouseId)),
      );
      if (short.length)
        warnings.push(
          `No alcanzará para lo apartado: ${short.map((p) => stock.products.get(p)!.name).join(", ")}.`,
        );
    }
    if (loose.size)
      warnings.push(
        `Sin elegir ubicación solo se cuenta lo que no tiene; lo demás no cambia: ${[...loose].join(", ")}.`,
      );
    if (warnings.length && !confirmed) throw new ConfirmError(warnings.join(" "));
    const status = transit ? "SENT" : "CONFIRMED";
    await audit(tx, ctx, "update", "stockDocument", id, { folio: doc.folio, status });
  }, LONG);
}

/** Da entrada a lo que llegó de otra sucursal. Lo que falte sigue en tránsito. */
export function receiveTransfer(ctx: Ctx, id: string, { lines }: ReceiveInput, confirmed = false) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const doc = await lockDocument(tx, companyId, id);
    if (doc.status !== "SENT") throw new UserError("Este traspaso no está en tránsito.");
    const warehouseId = doc.toWarehouseId!;
    await assertBranch(tx, ctx, warehouseId);
    await checkLocations(
      tx,
      companyId,
      lines.map((l) => ({ warehouseId, locationId: l.locationId })),
    );
    const pending = pendingOf(
      await tx.stockMove.findMany({ where: { companyId, documentId: id }, include: { lot: true } }),
    );
    const productIds = [...new Set([...pending.values()].map((m) => m.productId))];
    const stock = await openStock(tx, companyId, productIds, [warehouseId]);
    const arrived = lines.map((l) => {
      const line = pending.get(l.key);
      if (!line) throw new UserError("Un producto ya se recibió. Recarga la página.");
      return {
        ...l,
        productId: line.productId,
        lotId: line.lotId,
        lotCode: line.lot?.code ?? null,
      };
    });
    checkLines(arrived, stock.products, true);
    for (const { key, productId, lotId, quantity, locationId } of arrived) {
      const line = pending.get(key)!;
      const amount = new Decimal(quantity);
      const { name, unit } = stock.products.get(productId)!;
      if (amount.greaterThan(line.quantity))
        throw new UserError(
          `${name}: faltan por recibir ${line.quantity.toFixed()} ${unit.symbol}. Si llegó de más, regístralo con un ajuste.`,
        );
      pending.set(key, { ...line, quantity: line.quantity.minus(amount) });
      stock.move(
        { productId, warehouseId, lotId, quantity: amount, locationId: locationId || null },
        { revalue: false, transit: true },
      );
    }
    const missing = [...pending.values()].filter((m) => m.quantity.greaterThan(0));
    if (missing.length && !confirmed)
      throw new ConfirmError(
        `Falta por llegar: ${describe(missing, stock.products)}. Seguirá en tránsito hasta que llegue o la sucursal que lo envió cierre el traspaso.`,
      );
    await stock.save(id);
    if (!missing.length)
      await tx.stockDocument.update({
        where: { id },
        data: { status: "CONFIRMED", receivedAt: new Date() },
      });
    await audit(tx, ctx, "update", "stockDocument", id, {
      folio: doc.folio,
      received: arrived.map(({ productId, quantity, lotCode }) => ({
        productId,
        quantity,
        lotCode,
      })),
    });
  }, LONG);
}

/** "2 pza de Martillo, 1 pza de Taladro". */
const describe = (
  moves: { productId: string; quantity: Decimal }[],
  products: Map<string, { name: string; unit: { symbol: string } }>,
) =>
  moves
    .map(({ productId, quantity }) => {
      const { name, unit } = products.get(productId)!;
      return `${quantity.toFixed()} ${unit.symbol} de ${name}`;
    })
    .join(", ");

/** Cierra un traspaso que llegó incompleto: lo que falta regresa al almacén de donde salió. */
async function returnRest(tx: Tx, doc: Document, confirmed: boolean) {
  const { id, companyId, warehouseId } = doc;
  const pending = pendingOf(
    await tx.stockMove.findMany({ where: { companyId, documentId: id } }),
  ).values();
  const rest = [...pending];
  const productIds = [...new Set(rest.map((m) => m.productId))];
  const stock = await openStock(tx, companyId, productIds, [warehouseId]);
  if (!confirmed)
    throw new ConfirmError(
      `Regresará a la existencia de donde salió: ${describe(rest, stock.products)}. Si se perdió, después regístralo ahí con un ajuste.`,
    );
  for (const { productId, lotId, quantity, unitCost } of rest)
    stock.move(
      { productId, warehouseId, lotId, quantity, unitCost },
      { revalue: false, transit: true },
    );
  await stock.save(id);
  await tx.stockDocument.update({
    where: { id },
    data: { status: "CONFIRMED", receivedAt: new Date() },
  });
}

/**
 * Registra los movimientos de un borrador ya bloqueado y lo deja confirmado.
 * Devuelve en `loose` lo contado sin ubicación que también está en alguna, y en `costs` el costo promedio de cada producto antes de moverlo.
 */
async function register(
  tx: Tx,
  doc: Document,
  { picking = false, exact = false, transit = false } = {},
) {
  const { id, companyId, type, warehouseId, toWarehouseId, lines } = doc;
  const stock = await openStock(
    tx,
    companyId,
    [...new Set(lines.map((l) => l.productId))],
    toWarehouseId ? [...new Set([warehouseId, toWarehouseId])] : [warehouseId],
    picking || type === "ADJUST",
  );
  checkLines(lines, stock.products, doc.automatic);

  /** Dentro del mismo almacén solo cambia la ubicación. */
  const internal = toWarehouseId === warehouseId;
  const loose = new Set<string>();
  let free = false;
  /** Lo que costó lo usado en una preparación. */
  let spent = new Decimal(0);
  for (const line of lines) {
    const { productId, quantity, lotCode } = line;
    const product = stock.products.get(productId)!;
    const lot = lotCode
      ? await tx.lot.findUnique({ where: { productId_code: { productId, code: lotCode } } })
      : null;
    let lotId = lot?.id ?? null;
    const incoming = type === "IN" || type === "ADJUST";
    if (lotCode && !lot) {
      if (!incoming) throw new UserError(`${product.name}: no existe el lote o serie ${lotCode}.`);
      const { expiresAt } = line;
      const data = { companyId, productId, code: lotCode, expiresAt };
      lotId = (await tx.lot.create({ data })).id;
    } else if (lot && incoming && line.expiresAt) {
      if (!lot.expiresAt)
        await tx.lot.update({ where: { id: lot.id }, data: { expiresAt: line.expiresAt } });
      else if (dateText(lot.expiresAt) !== dateText(line.expiresAt))
        throw new UserError(
          `${product.name}: el lote ${lotCode} ya existe con caducidad ${dateLabel(lot.expiresAt)}.`,
        );
    }
    // Vacía la decide el sistema, salvo donde importa saber que no tiene.
    const locationId = exact ? line.locationId : (line.locationId ?? undefined);
    const base = { productId, lotId, locationId };
    switch (type) {
      case "IN":
        stock.move({ ...base, warehouseId, quantity, unitCost: line.unitCost });
        free ||= (line.unitCost ?? product.cost).isZero();
        break;
      case "OUT":
        stock.move({
          ...base,
          warehouseId,
          quantity: quantity.negated(),
          unitCost: line.unitCost,
        });
        break;
      case "PREPARE":
        // Lo producido va al final y vale lo que se usó en él.
        if (line.produced)
          stock.move({ ...base, warehouseId, quantity, unitCost: spent.div(quantity) });
        else {
          spent = spent.plus(product.cost.times(quantity));
          stock.move({ ...base, warehouseId, quantity: quantity.negated() });
        }
        break;
      case "TRANSFER":
        stock.move(
          {
            ...base,
            warehouseId,
            quantity: quantity.negated(),
            locationId: internal ? line.locationId : locationId,
          },
          { revalue: false, internal, transit },
        );
        if (transit) break;
        stock.move(
          {
            ...base,
            warehouseId: toWarehouseId!,
            quantity,
            locationId: internal ? line.toLocationId : (line.toLocationId ?? undefined),
          },
          { revalue: false, internal },
        );
        break;
      case "ADJUST": {
        const total = stock.balance(productId, warehouseId, lotId);
        // Donde se usan ubicaciones se cuenta cada una; si no, todo el almacén.
        const byLocation = line.locationId || stock.usesLocations(warehouseId);
        const before = byLocation
          ? stock.at({ productId, warehouseId, lotId }, line.locationId)
          : total;
        if (byLocation && !line.locationId && !before.equals(total)) loose.add(product.name);
        const difference = quantity.minus(before);
        if (!difference.isZero())
          stock.move(
            {
              ...base,
              warehouseId,
              quantity: difference,
              locationId: byLocation ? line.locationId : undefined,
            },
            { counted: true },
          );
      }
    }
  }
  await stock.save(id);
  await tx.stockDocument.update({
    where: { id },
    data: { status: transit ? "SENT" : "CONFIRMED", confirmedAt: new Date() },
  });
  return { free, loose, stock, costs: averageCosts(stock) };
}

const averageCosts = ({ products }: Awaited<ReturnType<typeof openStock>>) =>
  new Map([...products].map(([id, p]) => [id, p.cost]));

/**
 * Para otros módulos: comprueba que alcance lo que se va a apartar, sin mover existencias, y
 * devuelve los costos promedio. Lo apartado se calcula con las ventas por surtir (`reserved`).
 */
export async function reserveStock(
  tx: Tx,
  { companyId }: Ctx,
  warehouseId: string,
  lines: { productId: string; quantity: Decimal; lotCode: string | null }[],
) {
  const productIds = [...new Set(lines.map((l) => l.productId))];
  const stock = await openStock(tx, companyId, productIds, [warehouseId]);
  checkLines(lines, stock.products, true);
  const lots = await tx.lot.findMany({ where: { companyId, productId: { in: productIds } } });
  for (const { productId, quantity, lotCode } of lines) {
    const lot = lots.find((l) => l.productId === productId && l.code === lotCode);
    if (lotCode && !lot)
      throw new UserError(
        `${stock.products.get(productId)!.name}: no existe el lote o serie ${lotCode}.`,
      );
    stock.hold({ productId, warehouseId, lotId: lot?.id ?? null }, quantity);
  }
  return averageCosts(stock);
}

/**
 * Un borrador solo se marca; un confirmado además registra los movimientos inversos. Un traspaso
 * que ya llegó en parte no se cancela: se cierra y regresa lo que falta.
 */
export function cancelDocument(ctx: Ctx, id: string, confirmed = false) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const doc = await lockDocument(tx, companyId, id);
    if (doc.status === "CANCELLED") throw new UserError("Este movimiento ya está cancelado.");
    if (doc.automatic) throw new UserError("Se generó desde otro módulo; cancélalo ahí.");
    await assertBranch(tx, ctx, doc.warehouseId);
    const needed = doc.status === "DRAFT" ? "stock.write" : "stock.confirm";
    if (!can(ctx.permissions, needed)) throw new UserError("No tienes permiso.");
    if (doc.receivedAt)
      throw new UserError("La otra sucursal ya lo recibió. Para regresarlo, pide otro traspaso.");
    const trips =
      doc.status === "SENT" &&
      (await tx.stockDocument.findUniqueOrThrow({
        where: { id, companyId },
        include: { stops: carriedBy, moves: true },
      }));
    const moving = trips && onRoute(trips);
    if (moving)
      throw new UserError(
        `Va en ruta en el viaje ${moving.trip.folio}. Registra primero qué pasó con la entrega.`,
      );
    const done = trips && unreceived(trips);
    if (done && !confirmed)
      throw new ConfirmError(
        `El viaje ${done.trip.folio} ya lo entregó a ${done.receivedBy} y la otra sucursal no lo ha recibido. Lo que falta regresará a la existencia de donde salió.`,
      );
    const arrived = { companyId, documentId: id, quantity: { gt: 0 } };
    if (doc.status === "SENT" && (await tx.stockMove.count({ where: arrived }))) {
      await returnRest(tx, doc, confirmed);
      await audit(tx, ctx, "update", "stockDocument", id, { folio: doc.folio, closed: true });
      return;
    }
    if (!confirmed)
      throw new ConfirmError(
        doc.status === "DRAFT"
          ? `Se cancelará el borrador ${doc.folio}.`
          : `Se cancelará ${doc.folio} y se revertirán sus existencias.`,
      );
    if (doc.status !== "DRAFT") await revert(tx, doc);
    await tx.stockDocument.update({
      where: { id },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    });
    await audit(tx, ctx, "update", "stockDocument", id, { folio: doc.folio, status: "CANCELLED" });
  }, LONG);
}

/** Registra los movimientos inversos de un documento confirmado. */
async function revert(tx: Tx, doc: Document) {
  const { id, companyId, type, warehouseId, toWarehouseId } = doc;
  const transit = doc.status === "SENT";
  const internal = toWarehouseId === warehouseId;
  const moves = await tx.stockMove.findMany({
    where: { companyId, documentId: id },
    orderBy: { id: "asc" },
  });
  const stock = await openStock(
    tx,
    companyId,
    [...new Set(moves.map((m) => m.productId))],
    [...new Set(moves.map((m) => m.warehouseId))],
  );
  for (const { productId, warehouseId, lotId, locationId, quantity, unitCost } of moves.reverse())
    stock.move(
      { productId, warehouseId, lotId, locationId, quantity: quantity.negated(), unitCost },
      // Lo que entró pudo cambiar de ubicación: se toma de donde esté.
      { revalue: type !== "TRANSFER", internal, flexible: !internal, transit },
    );
  await stock.save(id);
}

type AutomaticDocument = {
  type: "IN" | "OUT" | "TRANSFER";
  warehouseId: string;
  toWarehouseId?: string;
  /** Falso si se puede cancelar desde Inventario. */
  automatic?: boolean;
  reason: string;
  /** Surte un pedido: puede tomar lo apartado. */
  picking?: boolean;
  /** Las ubicaciones se eligieron a mano: la vacía es "Sin ubicación" y no la decide el sistema. */
  exact?: boolean;
  lines: {
    productId: string;
    quantity: Decimal;
    lotCode: string | null;
    expiresAt?: Date | null;
    /** Sin valor, el costo promedio. */
    unitCost?: Decimal;
    locationId?: string | null;
    toLocationId?: string | null;
  }[];
};

/** Para otros módulos: crea y confirma un documento dentro de su transacción. */
export async function postStock(
  tx: Tx,
  ctx: Ctx,
  { type, lines, picking, exact, ...data }: AutomaticDocument,
) {
  const { companyId } = ctx;
  const { warehouseId, toWarehouseId } = data;
  await checkLocations(tx, companyId, [
    ...lines.map((l) => ({ warehouseId, locationId: l.locationId ?? "" })),
    ...(toWarehouseId
      ? lines.map((l) => ({ warehouseId: toWarehouseId, locationId: l.toLocationId ?? "" }))
      : []),
  ]);
  const { id, folio } = await tx.stockDocument.create({
    data: {
      automatic: true,
      ...data,
      companyId,
      type,
      folio: await documentFolio(
        tx,
        companyId,
        `stock.${type}`,
        typeInfo(type).folio,
        data.warehouseId,
      ),
    },
  });
  await tx.stockDocumentLine.createMany({
    data: lines.map((l, position) => ({ ...l, companyId, documentId: id, position })),
  });
  const { costs } = await register(tx, await lockDocument(tx, companyId, id), {
    picking,
    exact,
  });
  await audit(tx, ctx, "create", "stockDocument", id, { folio, reason: data.reason });
  return { id, costs };
}

/** Hace un bien con su receta: saca los ingredientes y lo mete ya hecho, al costo de lo usado. */
export function prepare(ctx: Ctx, input: PrepareInput) {
  const { companyId } = ctx;
  const { productId, warehouseId } = input;
  return db.$transaction(async (tx) => {
    await assertWarehouse(tx, ctx, warehouseId);
    const product = await tx.product.findFirst({
      where: { id: productId, companyId, type: "GOOD" },
      include: { ingredients: { orderBy: { position: "asc" } } },
    });
    if (!product?.ingredients.length) throw new UserError("El producto no tiene receta.");
    const made = input.quantity || product.recipeYield.times(input.batches).toFixed(4);
    const { id, folio } = await tx.stockDocument.create({
      data: {
        ...{ companyId, type: "PREPARE", warehouseId },
        reason: [product.name, input.notes].filter(Boolean).join(": "),
        folio: await documentFolio(
          tx,
          companyId,
          "stock.PREPARE",
          typeInfo("PREPARE").folio,
          warehouseId,
        ),
      },
    });
    const used = product.ingredients.map(({ ingredientId, quantity }) => ({
      productId: ingredientId,
      quantity: quantity.times(input.batches).toDecimalPlaces(4),
    }));
    await tx.stockDocumentLine.createMany({
      data: [...used, { productId, quantity: new Decimal(made), produced: true }].map(
        (l, position) => ({ ...l, companyId, documentId: id, position }),
      ),
    });
    await register(tx, await lockDocument(tx, companyId, id));
    await audit(tx, ctx, "create", "stockDocument", id, { folio, warehouseId });
    return { id };
  }, LONG);
}

/** Para otros módulos: cancela un documento creado con `postStock`. */
export async function cancelStock(tx: Tx, ctx: Ctx, id: string) {
  const doc = await lockDocument(tx, ctx.companyId, id);
  await revert(tx, doc);
  await tx.stockDocument.update({
    where: { id },
    data: { status: "CANCELLED", cancelledAt: new Date() },
  });
  await audit(tx, ctx, "update", "stockDocument", id, { folio: doc.folio, status: "CANCELLED" });
}

/** Cambia piezas de ubicación dentro de un almacén: un traspaso ya confirmado. */
export function relocate(ctx: Ctx, input: RelocateInput) {
  const { productId, warehouseId, quantity, lotCode } = input;
  const locationId = input.locationId || null;
  const toLocationId = input.toLocationId || null;
  return db.$transaction(async (tx) => {
    if (locationId === toLocationId) throw new UserError("Elige una ubicación distinta.");
    await assertWarehouse(tx, ctx, warehouseId);
    const line = { productId, lotCode: lotCode || null, locationId, toLocationId };
    return postStock(tx, ctx, {
      type: "TRANSFER",
      warehouseId,
      toWarehouseId: warehouseId,
      automatic: false,
      reason: "Cambio de ubicación",
      lines: [{ ...line, quantity: new Decimal(quantity) }],
    });
  });
}

/** Reemplaza los mínimos y las ubicaciones habituales de un producto; vacío los quita. */
export function saveMinimums(ctx: Ctx, productId: string, { minimums, locations }: MinimumsInput) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const product = await tx.product.findFirst({
      where: { id: productId, companyId, type: "GOOD" },
      include: { unit: true },
    });
    if (!product) throw new UserError("El producto no existe o no lleva existencias.");
    const rows = [...new Set([...Object.keys(minimums), ...Object.keys(locations)])]
      .map((warehouseId) => ({
        companyId,
        productId,
        warehouseId,
        minimum: Number(minimums[warehouseId]) > 0 ? minimums[warehouseId] : null,
        locationId: locations[warehouseId] || null,
      }))
      .filter((r) => r.minimum || r.locationId);
    if (!product.unit.allowsDecimals && rows.some((r) => !new Decimal(r.minimum ?? 0).isInteger()))
      throw new UserError(`${product.unit.name} solo permite cantidades enteras.`);
    const known = await tx.warehouse.count({
      where: { companyId, id: { in: rows.map((r) => r.warehouseId) } },
    });
    if (known !== rows.length) throw new UserError("El almacén no existe.");
    await checkLocations(
      tx,
      companyId,
      rows.map((r) => ({ warehouseId: r.warehouseId, locationId: r.locationId ?? "" })),
    );
    await tx.stockMinimum.deleteMany({ where: { productId, companyId } });
    await tx.stockMinimum.createMany({ data: rows });
    await audit(tx, ctx, "update", "stockMinimum", productId, { minimums, locations });
  });
}
