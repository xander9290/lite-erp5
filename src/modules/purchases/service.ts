import "server-only";
import { sumLines } from "@/core/amounts";
import { audit } from "@/core/audit";
import { assertBranch, assertWarehouse } from "@/core/branch";
import type { Ctx } from "@/core/context";
import { db, type Tx } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import { Decimal } from "@/core/money";
import { can } from "@/core/permissions";
import { documentFolio } from "@/core/sequence";
import { cancelStock, postStock } from "@/modules/inventory";
import { purchaseAmounts, unitFactor } from "./pricing";
import type { PurchaseInput, ReceiptInput, ReturnValues } from "./schemas";

const LONG = { timeout: 30_000 };
const zero = new Decimal(0);

/** Quien compra necesita los costos; quien solo recibe, no. */
export const seesCosts = ({ permissions }: Ctx) =>
  ["purchase.write", "purchase.confirm", "stock.cost"].some((p) => can(permissions, p));

async function lockPurchase(tx: Tx, companyId: string, id: string) {
  await tx.$queryRaw`SELECT 1 FROM "Purchase" WHERE "id" = ${id} FOR UPDATE`;
  const purchase = await tx.purchase.findFirst({
    where: { id, companyId },
    include: { lines: { orderBy: { position: "asc" } } },
  });
  if (!purchase) throw new UserError("La compra no existe.");
  return purchase;
}

async function lockConfirmed(tx: Tx, companyId: string, id: string) {
  const purchase = await lockPurchase(tx, companyId, id);
  if (purchase.status !== "CONFIRMED") throw new UserError("La compra no está confirmada.");
  return purchase;
}

const assertMember = async (tx: Tx, companyId: string, id: string, active?: true) => {
  if (!(await tx.membership.count({ where: { id, companyId, active } })))
    throw new UserError("El usuario elegido no existe o ya no tiene acceso.");
};

export function savePurchase(ctx: Ctx, id: string | null, input: PurchaseInput) {
  const { companyId } = ctx;
  const { supplierId, buyerId, warehouseId, notes } = input;
  return db.$transaction(async (tx) => {
    const current = id ? await lockPurchase(tx, companyId, id) : null;
    if (current && current.status !== "DRAFT")
      throw new UserError("Solo se puede editar un borrador.");
    const supplier = await tx.contact.findFirst({
      where: { id: supplierId, companyId, active: true, isSupplier: true },
    });
    if (!supplier) throw new UserError("El proveedor no existe o está archivado.");
    await assertWarehouse(tx, ctx, warehouseId, current?.warehouseId);
    await assertMember(tx, companyId, buyerId, current?.buyerId === buyerId ? undefined : true);

    const products = await tx.product.findMany({
      where: { companyId, id: { in: input.lines.map((l) => l.productId) } },
      include: { unit: true, units: true, taxes: { include: { tax: true } } },
    });
    const lines = input.lines.map((line, position) => {
      const p = products.find((x) => x.id === line.productId);
      if (!p) throw new UserError("Un producto no existe.");
      if (!p.active) throw new UserError(`${p.name} está archivado.`);
      if (!p.isPurchased) throw new UserError(`${p.name} no está marcado para comprarse.`);
      const units = p.units.map((u) => ({ name: u.name, factor: u.factor.toFixed() }));
      const factor = unitFactor({ units }, line.unitName);
      if (!factor) throw new UserError(`${p.name} ya no se compra por ${line.unitName}.`);
      if (!p.unit.allowsDecimals && !new Decimal(line.quantity).times(factor).isInteger())
        throw new UserError(`${p.name}: ${p.unit.name} solo permite cantidades enteras.`);
      const { subtotal, taxes, total } = purchaseAmounts(line, {
        taxes: p.taxes.map(({ tax }) => ({ ...tax, rate: tax.rate.toFixed() })),
      });
      return {
        companyId,
        position,
        productId: p.id,
        name: p.name,
        sku: p.sku,
        symbol: p.unit.symbol,
        movesStock: p.type === "GOOD",
        unitName: line.unitName || p.unit.name,
        factor,
        quantity: line.quantity,
        unitCost: line.unitCost,
        discount: line.discount,
        subtotal,
        taxes,
        total,
      };
    });
    const { subtotal, total } = sumLines(lines);
    const data = {
      supplierId,
      supplierName: supplier.name,
      supplierTaxId: supplier.taxId,
      buyerId,
      warehouseId,
      date: new Date(input.date),
      expectedDate: input.expectedDate ? new Date(input.expectedDate) : null,
      notes,
      subtotal,
      total,
    };
    const purchase = id
      ? await tx.purchase.update({ where: { id, companyId }, data })
      : await tx.purchase.create({
          data: {
            ...data,
            companyId,
            folio: await documentFolio(tx, companyId, "purchase", "COM/", warehouseId),
          },
        });
    await tx.purchaseLine.deleteMany({ where: { purchaseId: purchase.id, companyId } });
    await tx.purchaseLine.createMany({
      data: lines.map(({ taxes, ...l }) => ({
        ...l,
        purchaseId: purchase.id,
        taxes: taxes.map((t) => ({ name: t.name, amount: t.amount.toFixed(2) })),
      })),
    });
    // Sin costos: la auditoría la ve quien quizá no tiene ese permiso.
    await audit(tx, ctx, id ? "update" : "create", "purchase", purchase.id, {
      folio: purchase.folio,
      supplierId,
      buyerId,
      warehouseId,
      lines: input.lines.map(({ productId, unitName, quantity }) => ({
        productId,
        unitName,
        quantity,
      })),
    });
    return purchase;
  }, LONG);
}

export function confirmPurchase(ctx: Ctx, id: string, confirmed = false) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const purchase = await lockPurchase(tx, companyId, id);
    if (purchase.status !== "DRAFT") throw new UserError("Esta compra ya no es un borrador.");
    await assertBranch(tx, ctx, purchase.warehouseId);
    const supplier = await tx.contact.findUniqueOrThrow({ where: { id: purchase.supplierId } });
    if (!supplier.active || !supplier.isSupplier)
      throw new UserError(`${supplier.name} está archivado o ya no es proveedor.`);
    // En el mismo orden que Inventario; así tipo y unidad no cambian mientras se confirma.
    const ids = purchase.lines.map((l) => l.productId);
    await tx.$queryRaw`SELECT 1 FROM "Product" WHERE "id" = ANY(${ids}) ORDER BY "id" FOR UPDATE`;
    const products = await tx.product.findMany({
      where: { companyId, id: { in: ids } },
      include: { unit: true },
    });
    for (const line of purchase.lines) {
      const p = products.find((x) => x.id === line.productId)!;
      if (!p.active || !p.isPurchased)
        throw new UserError(`${p.name} está archivado o ya no se compra.`);
      if (p.unit.symbol !== line.symbol || (p.type === "GOOD") !== line.movesStock)
        throw new UserError(
          `${p.name} cambió de tipo o unidad. Quita su línea y agrégala de nuevo.`,
        );
    }
    const free = purchase.lines.filter((l) => l.subtotal.isZero());
    if (free.length && !confirmed)
      throw new ConfirmError(`Con costo cero: ${free.map((l) => l.name).join(", ")}.`);
    await tx.purchase.update({
      where: { id },
      data: {
        status: "CONFIRMED",
        pending: true,
        confirmedAt: new Date(),
        supplierName: supplier.legalName ?? supplier.name,
        supplierTaxId: supplier.taxId,
      },
    });
    await audit(tx, ctx, "update", "purchase", id, { folio: purchase.folio, status: "CONFIRMED" });
  }, LONG);
}

export function cancelPurchase(ctx: Ctx, id: string, confirmed = false) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const { status, folio, warehouseId } = await lockPurchase(tx, companyId, id);
    await assertBranch(tx, ctx, warehouseId);
    if (status === "CANCELLED") throw new UserError("Esta compra ya está cancelada.");
    if (!can(ctx.permissions, status === "DRAFT" ? "purchase.write" : "purchase.confirm"))
      throw new UserError("No tienes permiso.");
    if (await tx.receipt.count({ where: { purchaseId: id, companyId, cancelledAt: null } }))
      throw new UserError("Anula primero sus recepciones.");
    if (!confirmed) throw new ConfirmError(`Se cancelará ${folio}.`);
    await tx.purchase.update({
      where: { id },
      data: { status: "CANCELLED", cancelledAt: new Date(), pending: false },
    });
    await audit(tx, ctx, "update", "purchase", id, { folio, status: "CANCELLED" });
  });
}

/** Lo recibido de cada línea, en la unidad del producto. */
export async function receivedByLine(tx: Tx, companyId: string, purchaseIds: string[]) {
  const sums = await tx.receiptLine.groupBy({
    by: ["purchaseLineId"],
    where: { companyId, receipt: { purchaseId: { in: purchaseIds }, cancelledAt: null } },
    _sum: { quantity: true },
  });
  return new Map(sums.map((s) => [s.purchaseLineId, s._sum.quantity ?? zero]));
}

type Locked = Awaited<ReturnType<typeof lockPurchase>>;

const leftOf = (line: Locked["lines"][number], received: Map<string, Decimal>) =>
  line.quantity.times(line.factor).minus(received.get(line.id) ?? 0);

/** Actualiza si aún queda algo por recibir. */
async function refreshPending(tx: Tx, purchase: Locked, closedAt = purchase.closedAt) {
  const received = await receivedByLine(tx, purchase.companyId, [purchase.id]);
  const pending = !closedAt && purchase.lines.some((l) => leftOf(l, received).greaterThan(0));
  await tx.purchase.update({ where: { id: purchase.id }, data: { closedAt, pending } });
}

/** Da por no surtido lo que falta, o lo vuelve a esperar. */
export function closePurchase(ctx: Ctx, id: string, close: boolean, confirmed = false) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const purchase = await lockConfirmed(tx, companyId, id);
    await assertBranch(tx, ctx, purchase.warehouseId);
    if (close && !purchase.pending) throw new UserError("La compra no tiene nada pendiente.");
    if (!close && !purchase.closedAt) throw new UserError("La compra no está cerrada.");
    if (close && !confirmed)
      throw new ConfirmError(`Ya no se podrá recibir lo que falta de ${purchase.folio}.`);
    await refreshPending(tx, purchase, close ? new Date() : null);
    await audit(tx, ctx, "update", "purchase", id, { folio: purchase.folio, closed: close });
  });
}

export function receivePurchase(ctx: Ctx, purchaseId: string, input: ReceiptInput) {
  const { companyId } = ctx;
  const { warehouseId, receivedById, reference } = input;
  return db.$transaction(async (tx) => {
    const purchase = await lockConfirmed(tx, companyId, purchaseId);
    if (purchase.closedAt)
      throw new UserError("La compra está cerrada. Reábrela para recibir más.");
    await assertWarehouse(tx, ctx, warehouseId, purchase.warehouseId);
    await assertMember(tx, companyId, receivedById, true);
    const products = await tx.product.findMany({
      where: { companyId, id: { in: purchase.lines.map((l) => l.productId) } },
      include: { unit: true },
    });
    const received = await receivedByLine(tx, companyId, [purchaseId]);

    const rows = input.lines.flatMap((row) => {
      const line = purchase.lines.find((l) => l.id === row.purchaseLineId);
      if (!line) throw new UserError("Un producto no pertenece a la compra.");
      const product = products.find((p) => p.id === line.productId)!;
      const quantity = new Decimal(row.quantity);
      if (!product.unit.allowsDecimals && !quantity.isInteger())
        throw new UserError(`${line.name}: ${product.unit.name} solo permite cantidades enteras.`);
      const left = leftOf(line, received);
      if (quantity.greaterThan(left))
        throw new UserError(
          `${line.name}: solo quedan ${left.toFixed()} ${line.symbol} por recibir.`,
        );
      received.set(line.id, (received.get(line.id) ?? zero).plus(quantity));

      const net =
        seesCosts(ctx) && row.unitCost
          ? new Decimal(row.unitCost)
          : line.unitCost.times(new Decimal(100).minus(line.discount)).div(100);
      const base = {
        line,
        quantity,
        unitCost: net.div(line.factor).toDecimalPlaces(6),
        lotCode: row.lotCode || null,
        expiresAt: row.lotCode && row.expiresAt ? new Date(row.expiresAt) : null,
        locationId: row.locationId || null,
      };
      if (product.tracking !== "SERIAL") return [base];
      const serials = row.lotCode.split(/[\n,;]+/).flatMap((s) => s.trim() || []);
      if (!quantity.equals(serials.length))
        throw new UserError(
          `${line.name}: escribiste ${serials.length} series y recibes ${quantity.toFixed()}.`,
        );
      return serials.map((lotCode) => ({ ...base, lotCode, quantity: new Decimal(1) }));
    });

    const folio = await documentFolio(tx, companyId, "receipt", "REC/", warehouseId);
    const goods = rows.filter((r) => r.line.movesStock);
    const stock = goods.length
      ? await postStock(tx, ctx, {
          type: "IN",
          warehouseId,
          exact: true,
          reason: `Recepción ${folio} de ${purchase.folio}`,
          lines: goods.map(({ line, ...r }) => ({ ...r, productId: line.productId })),
        })
      : null;
    const receipt = await tx.receipt.create({
      data: {
        companyId,
        purchaseId,
        folio,
        receivedById,
        warehouseId,
        reference,
        stockDocumentId: stock?.id,
      },
    });
    await tx.receiptLine.createMany({
      data: rows.map(({ line, quantity, unitCost, lotCode }, position) => ({
        companyId,
        receiptId: receipt.id,
        position,
        purchaseLineId: line.id,
        quantity,
        unitCost,
        lotCode,
      })),
    });
    await refreshPending(tx, purchase);
    await audit(tx, ctx, "create", "receipt", receipt.id, {
      folio,
      purchase: purchase.folio,
      receivedById,
      warehouseId,
      reference,
      lines: rows.map((r) => ({
        productId: r.line.productId,
        quantity: r.quantity.toFixed(),
        lotCode: r.lotCode,
      })),
    });
    return receipt;
  }, LONG);
}

export function cancelReceipt(ctx: Ctx, id: string, confirmed = false) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const found = await tx.receipt.findFirst({ where: { id, companyId } });
    if (!found) throw new UserError("La recepción no existe.");
    const purchase = await lockConfirmed(tx, companyId, found.purchaseId);
    await assertBranch(tx, ctx, purchase.warehouseId);
    // Se vuelve a leer con la compra bloqueada, por si otro la anuló mientras tanto.
    const { folio, cancelledAt, stockDocumentId } = await tx.receipt.findUniqueOrThrow({
      where: { id },
    });
    if (cancelledAt) throw new UserError("Ya está anulada.");
    const returned = await tx.purchaseReturnLine.count({
      where: { companyId, receiptLine: { receiptId: id }, return: { cancelledAt: null } },
    });
    if (returned) throw new UserError("Anula primero sus devoluciones.");
    const billed = await tx.supplierInvoiceReceipt.findFirst({
      where: { companyId, receiptId: id, invoice: { status: { not: "CANCELLED" } } },
      include: { invoice: true },
    });
    if (billed)
      throw new UserError(`Está en la factura ${billed.invoice.folio}. Cancélala primero.`);
    if (!confirmed)
      throw new ConfirmError(`Se anulará ${folio} y su mercancía saldrá del almacén.`);
    if (stockDocumentId) await cancelStock(tx, ctx, stockDocumentId);
    await tx.receipt.update({ where: { id }, data: { cancelledAt: new Date() } });
    await refreshPending(tx, purchase);
    await audit(tx, ctx, "update", "receipt", id, { folio, status: "CANCELLED" });
  }, LONG);
}

export function returnPurchase(ctx: Ctx, purchaseId: string, input: ReturnValues) {
  const { companyId } = ctx;
  const { warehouseId, reason } = input;
  return db.$transaction(async (tx) => {
    const purchase = await lockConfirmed(tx, companyId, purchaseId);
    await assertWarehouse(tx, ctx, warehouseId, purchase.warehouseId);
    const receiptLines = await tx.receiptLine.findMany({
      where: { companyId, receipt: { purchaseId, cancelledAt: null } },
      include: {
        purchaseLine: { include: { product: { include: { unit: true } } } },
        returns: { where: { return: { cancelledAt: null } } },
      },
    });
    const wanted = Object.entries(input.quantities).filter(([, q]) => Number(q) > 0);
    if (!wanted.length) throw new UserError("Escribe la cantidad de al menos un producto.");
    const lines = wanted.map(([lineId, text]) => {
      const line = receiptLines.find((l) => l.id === lineId);
      if (!line) throw new UserError("Un producto no pertenece a la compra.");
      const { name, product } = line.purchaseLine;
      const quantity = new Decimal(text);
      if (!product.unit.allowsDecimals && !quantity.isInteger())
        throw new UserError(`${name}: ${product.unit.name} solo permite cantidades enteras.`);
      const left = line.returns.reduce((sum, r) => sum.minus(r.quantity), line.quantity);
      if (quantity.greaterThan(left))
        throw new UserError(`${name}: solo quedan ${left.toFixed()} por devolver.`);
      return { line, quantity };
    });

    const folio = await documentFolio(tx, companyId, "purchaseReturn", "DVP/", warehouseId);
    const goods = lines.filter((l) => l.line.purchaseLine.movesStock);
    const stock = goods.length
      ? await postStock(tx, ctx, {
          type: "OUT",
          warehouseId,
          reason: `Devolución ${folio} de ${purchase.folio}`,
          lines: goods.map(({ line, quantity }) => ({
            productId: line.purchaseLine.productId,
            quantity,
            lotCode: line.lotCode,
            unitCost: line.unitCost,
            locationId: input.locationId || null,
          })),
        })
      : null;
    const saved = await tx.purchaseReturn.create({
      data: { companyId, purchaseId, folio, warehouseId, reason, stockDocumentId: stock?.id },
    });
    await tx.purchaseReturnLine.createMany({
      data: lines.map(({ line, quantity }) => ({
        returnId: saved.id,
        companyId,
        receiptLineId: line.id,
        quantity,
      })),
    });
    await audit(tx, ctx, "create", "purchaseReturn", saved.id, {
      folio,
      purchase: purchase.folio,
      reason,
      warehouseId,
      lines: lines.map(({ line, quantity }) => ({
        productId: line.purchaseLine.productId,
        quantity: quantity.toFixed(),
        lotCode: line.lotCode,
      })),
    });
    return saved;
  }, LONG);
}

export function cancelReturn(ctx: Ctx, id: string, confirmed = false) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const found = await tx.purchaseReturn.findFirst({ where: { id, companyId } });
    if (!found) throw new UserError("La devolución no existe.");
    const { warehouseId } = await lockConfirmed(tx, companyId, found.purchaseId);
    await assertBranch(tx, ctx, warehouseId);
    const { folio, cancelledAt, createdAt, stockDocumentId } =
      await tx.purchaseReturn.findUniqueOrThrow({ where: { id } });
    if (cancelledAt) throw new UserError("Ya está anulada.");
    const billed = await tx.supplierInvoice.findFirst({
      where: {
        companyId,
        status: "CONFIRMED",
        confirmedAt: { gt: createdAt },
        receipts: {
          some: { receipt: { lines: { some: { returns: { some: { returnId: id } } } } } },
        },
      },
    });
    if (billed)
      throw new UserError(`La factura ${billed.folio} ya la descuenta. Cancélala primero.`);
    if (!confirmed)
      throw new ConfirmError(`Se anulará ${folio} y su mercancía regresará al almacén.`);
    if (stockDocumentId) await cancelStock(tx, ctx, stockDocumentId);
    await tx.purchaseReturn.update({ where: { id }, data: { cancelledAt: new Date() } });
    await audit(tx, ctx, "update", "purchaseReturn", id, { folio, status: "CANCELLED" });
  }, LONG);
}
