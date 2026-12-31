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
import { typeInfo, type DocumentInput, type MinimumsValues, type WarehouseValues } from "./schemas";
import { openStock } from "./stock";
import { toPickRows } from "./to-pick";

/** Un documento puede traer cientos de líneas. */
const LONG = { timeout: 30_000 };

export function saveWarehouse(ctx: Ctx, id: string | null, input: WarehouseValues) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const branch = { id: input.branchId, companyId, active: true };
    if (input.active && !(await tx.branch.count({ where: branch })))
      throw new UserError("La sucursal no existe o está archivada.");
    if (id && !input.active) {
      await tx.$queryRaw`SELECT 1 FROM "Warehouse" WHERE "id" = ${id} FOR UPDATE`;
      const stock = await tx.stockMove.groupBy({
        by: ["productId"],
        where: { companyId, warehouseId: id },
        having: { quantity: { _sum: { not: 0 } } },
      });
      if (stock.length)
        throw new UserError(`Tiene existencias de ${stock.length} productos. Traspásalas antes.`);
      if (!(await tx.warehouse.count({ where: { companyId, active: true, NOT: { id } } })))
        throw new UserError("Debe quedar al menos un almacén activo.");
    }
    const warehouse = id
      ? await tx.warehouse.update({ where: { id, companyId }, data: input })
      : await tx.warehouse.create({ data: { ...input, companyId } });
    await audit(tx, ctx, id ? "update" : "create", "warehouse", warehouse.id, input);
    return warehouse;
  });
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
    await assertBranch(tx, ctx, doc.warehouseId);
    const { free } = await register(tx, doc);
    const warnings = free ? ["Hay productos que entrarán con costo cero."] : [];
    if (doc.type === "ADJUST") {
      const products = [...new Set(doc.lines.map((l) => l.productId))];
      const pending = (await toPickRows(tx, companyId, products)).filter(
        (t) => t.warehouseId === doc.warehouseId,
      );
      if (pending.length)
        warnings.push(
          `Vendido por surtir: ${pending.map((t) => `${t.name}, ${t.quantity.toFixed()} ${t.symbol}`).join("; ")}. Si lo contaste, réstalo.`,
        );
    }
    if (warnings.length && !confirmed) throw new ConfirmError(warnings.join(" "));
    await audit(tx, ctx, "update", "stockDocument", id, { folio: doc.folio, status: "CONFIRMED" });
  }, LONG);
}

/**
 * Registra los movimientos de un borrador ya bloqueado y lo deja confirmado.
 * Devuelve en `costs` el costo promedio de cada producto antes de moverlo.
 */
async function register(tx: Tx, doc: Document) {
  const { id, companyId, type, warehouseId, toWarehouseId, lines } = doc;
  const stock = await openStock(
    tx,
    companyId,
    [...new Set(lines.map((l) => l.productId))],
    toWarehouseId ? [warehouseId, toWarehouseId] : [warehouseId],
  );
  checkLines(lines, stock.products, doc.automatic);

  let free = false;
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
    const base = { productId, lotId };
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
      case "TRANSFER":
        stock.move({ ...base, warehouseId, quantity: quantity.negated() }, false);
        stock.move({ ...base, warehouseId: toWarehouseId!, quantity }, false);
        break;
      case "ADJUST": {
        const difference = quantity.minus(stock.balance(productId, warehouseId, lotId));
        if (!difference.isZero()) stock.move({ ...base, warehouseId, quantity: difference });
      }
    }
  }
  await stock.save(id);
  await tx.stockDocument.update({
    where: { id },
    data: { status: "CONFIRMED", confirmedAt: new Date() },
  });
  return { free, costs: new Map([...stock.products].map(([id, p]) => [id, p.cost])) };
}

/** Un borrador solo se marca; un confirmado además registra los movimientos inversos. */
export function cancelDocument(ctx: Ctx, id: string, confirmed = false) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const doc = await lockDocument(tx, companyId, id);
    if (doc.status === "CANCELLED") throw new UserError("Este movimiento ya está cancelado.");
    if (doc.automatic) throw new UserError("Se generó desde otro módulo; cancélalo ahí.");
    await assertBranch(tx, ctx, doc.warehouseId);
    const needed = doc.status === "DRAFT" ? "stock.write" : "stock.confirm";
    if (!can(ctx.permissions, needed)) throw new UserError("No tienes permiso.");
    if (!confirmed)
      throw new ConfirmError(
        doc.status === "DRAFT"
          ? `Se cancelará el borrador ${doc.folio}.`
          : `Se cancelará ${doc.folio} y se revertirán sus existencias.`,
      );
    if (doc.status === "CONFIRMED") await revert(tx, doc);
    await tx.stockDocument.update({
      where: { id },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    });
    await audit(tx, ctx, "update", "stockDocument", id, { folio: doc.folio, status: "CANCELLED" });
  }, LONG);
}

/** Registra los movimientos inversos de un documento confirmado. */
async function revert(tx: Tx, { id, companyId, type }: Document) {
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
  for (const { productId, warehouseId, lotId, quantity, unitCost } of moves.reverse())
    stock.move(
      { productId, warehouseId, lotId, quantity: quantity.negated(), unitCost },
      type !== "TRANSFER",
    );
  await stock.save(id);
}

type AutomaticDocument = {
  type: "IN" | "OUT";
  warehouseId: string;
  reason: string;
  lines: {
    productId: string;
    quantity: Decimal;
    lotCode: string | null;
    expiresAt?: Date | null;
    /** Sin valor, el costo promedio. */
    unitCost?: Decimal;
  }[];
};

/** Para otros módulos: crea y confirma un documento dentro de su transacción. */
export async function postStock(tx: Tx, ctx: Ctx, { type, lines, ...data }: AutomaticDocument) {
  const { companyId } = ctx;
  const { id, folio } = await tx.stockDocument.create({
    data: {
      ...data,
      companyId,
      type,
      automatic: true,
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
  const { costs } = await register(tx, await lockDocument(tx, companyId, id));
  await audit(tx, ctx, "create", "stockDocument", id, { folio, reason: data.reason });
  return { id, costs };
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

/** Reemplaza los mínimos de un producto; vacío o cero quita el del almacén. */
export function saveMinimums(ctx: Ctx, productId: string, { minimums }: MinimumsValues) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const product = await tx.product.findFirst({
      where: { id: productId, companyId, type: "GOOD" },
      include: { unit: true },
    });
    if (!product) throw new UserError("El producto no existe o no lleva existencias.");
    const rows = Object.entries(minimums)
      .filter(([, minimum]) => Number(minimum) > 0)
      .map(([warehouseId, minimum]) => ({ companyId, productId, warehouseId, minimum }));
    if (!product.unit.allowsDecimals && rows.some((r) => !new Decimal(r.minimum).isInteger()))
      throw new UserError(`${product.unit.name} solo permite cantidades enteras.`);
    const known = await tx.warehouse.count({
      where: { companyId, id: { in: rows.map((r) => r.warehouseId) } },
    });
    if (known !== rows.length) throw new UserError("El almacén no existe.");
    await tx.stockMinimum.deleteMany({ where: { productId, companyId } });
    await tx.stockMinimum.createMany({ data: rows });
    await audit(tx, ctx, "update", "stockMinimum", productId, { minimums });
  });
}
