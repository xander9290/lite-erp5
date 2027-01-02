import "server-only";
import { audit } from "@/core/audit";
import { assertBranch } from "@/core/branch";
import type { Ctx } from "@/core/context";
import { dateText, formatDateTime } from "@/core/dates";
import { db, type Tx } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import { BILL_TYPES, billLabel, orderLabel } from "@/core/menu";
import { Decimal, formatMoney } from "@/core/money";
import { formatPhone } from "@/core/phone";
import { documentFolio, nextOrder } from "@/core/sequence";
import type { Prisma } from "@/generated/prisma/client";
import { postStock } from "@/modules/inventory";
import { kitchenAreas, recipesOf } from "@/modules/products";
import { billWarehouse, lockTable, receiptLine, writeTicket } from "./counter";
import { minutesSince, sendNew } from "./kitchen";
import { getSaleValues, saleProducts } from "./queries";
import type {
  BillTicketInput,
  BillValues,
  CancelItemsInput,
  MoveInput,
  SplitInput,
} from "./schemas";
import { queueKitchen } from "./receipts";
import { inputLines, lockSale, LONG, modifierIds, writeSale } from "./service";

/** Guarda la cuenta; `send` manda a la cocina lo que falte. No pide turno. */
export const saveBill = (ctx: Ctx, input: BillTicketInput, send: boolean) =>
  db.$transaction(async (tx) => {
    const { sale } = await writeTicket(tx, ctx, input);
    if (send) await sendNew(tx, ctx, sale.id);
    return sale;
  }, LONG);

/** Cuenta abierta, bloqueada. */
export async function lockBill(tx: Tx, ctx: Ctx, id: string) {
  const { bill, ...sale } = await lockSale(tx, ctx.companyId, id);
  if (!bill) throw new UserError("La cuenta no existe.");
  if (sale.status !== "DRAFT")
    throw new UserError(
      `Esta cuenta ya está ${sale.status === "CONFIRMED" ? "cobrada" : "cerrada"}.`,
    );
  const branchId = await assertBranch(tx, ctx, sale.warehouseId);
  return { ...sale, bill, branchId };
}

/** La cierra sin cobrar. Lo que tuviera ya se canceló o pasó a otra cuenta. */
async function closeEmpty(tx: Tx, ctx: Ctx, id: string, data: object = {}) {
  await tx.sale.update({
    where: { id },
    data: { status: "CANCELLED", cancelledAt: new Date(), subtotal: 0, total: 0 },
  });
  await audit(tx, ctx, "update", "sale", id, { status: "CANCELLED", total: "0.00", ...data });
}

const bump = (tx: Tx, saleId: string, data: object = {}) =>
  tx.bill.update({ where: { saleId }, data: { ...data, version: { increment: 1 } } });

/**
 * Pasa la cuenta a otra mesa. Si está ocupada se juntan, y queda la que ya estaba ahí.
 * Así también se vuelve a juntar una cuenta dividida, con su misma mesa.
 */
export function moveBill(
  ctx: Ctx,
  id: string,
  tableId: string,
  confirmed = false,
  people: number | null = null,
) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    // Un cambio de mesa a la vez por sucursal: dos cruzados se esperarían uno al otro.
    const from = await tx.sale.findFirst({
      where: { id, companyId },
      include: { warehouse: true },
    });
    if (!from) throw new UserError("La cuenta no existe.");
    const { branchId } = from.warehouse;
    await tx.$queryRaw`SELECT 1 FROM "Branch" WHERE "id" = ${branchId} FOR NO KEY UPDATE`;
    const table = await lockTable(tx, ctx, branchId, tableId);
    const { bill, lines, subtotal, total } = await lockBill(tx, ctx, id);
    const other = table.bills.find((b) => b.saleId !== id);
    if (!other) {
      if (bill.tableId === tableId) throw new UserError(`La cuenta ya está en ${table.name}.`);
      await bump(tx, id, {
        ...{ type: "TABLE", tableId, part: 1, driverId: null, leftAt: null },
        guests: bill.guests ?? people,
      });
      await audit(tx, ctx, "update", "sale", id, { tableId: table.name });
      return { id };
    }
    const target = await lockBill(tx, ctx, other.saleId);
    if (!confirmed)
      throw new ConfirmError(
        `${table.name} ya tiene una cuenta de ${formatMoney(target.total)}. Se juntarán en ella.`,
      );
    await tx.saleLine.updateMany({
      where: { saleId: id, companyId },
      data: { saleId: target.id, position: { increment: target.lines.length } },
    });
    await tx.kitchenOrder.updateMany({
      where: { saleId: id, companyId },
      data: { saleId: target.id },
    });
    const sum = target.total.plus(total);
    await tx.sale.update({
      where: { id: target.id },
      data: { subtotal: target.subtotal.plus(subtotal), total: sum },
    });
    const guests = (target.bill.guests ?? 0) + (bill.guests ?? people ?? 0);
    await bump(tx, target.id, { guests: guests || null });
    await audit(tx, ctx, "update", "sale", target.id, {
      joined: `${from.folio}, ${lines.length} ${lines.length === 1 ? "producto" : "productos"}`,
      total: sum.toFixed(2),
    });
    await closeEmpty(tx, ctx, id, { joinedTo: target.folio });
    return { id: target.id };
  }, LONG);
}

/** Cambia una cuenta abierta de mesa o de servicio. Lo enviado a la cocina sigue igual. */
export function changeService(
  ctx: Ctx,
  id: string,
  { type, tableId, guests, ...to }: MoveInput,
  confirmed = false,
) {
  if (type === "TABLE") return moveBill(ctx, id, tableId, confirmed, guests);
  return db.$transaction(async (tx) => {
    const { bill } = await lockBill(tx, ctx, id);
    if (bill.type === type)
      throw new UserError(`La cuenta ya es ${BILL_TYPES[type].toLowerCase()}.`);
    if (bill.leftAt)
      throw new UserError("Un repartidor ya la lleva. Márcala como no entregada en Domicilios.");
    const address = type === "DELIVERY" ? to.address : "";
    await bump(tx, id, {
      ...{ type, tableId: null, guests: null, part: 1 },
      ...{ name: to.name, phone: to.phone, address },
    });
    await audit(tx, ctx, "update", "sale", id, {
      service: [BILL_TYPES[type], to.name, address].filter(Boolean).join(" · "),
    });
    return { id };
  }, LONG);
}

/** Vuelve a escribir la cuenta con las líneas que le quedaron, para calcular sus importes. */
const rewrite = (tx: Tx, ctx: Ctx, sale: Awaited<ReturnType<typeof lockSale>>) =>
  writeSale(
    tx,
    // Conserva los precios libres ya autorizados, aunque cambie la cantidad.
    { ...ctx, permissions: [...ctx.permissions, "sale.price"] },
    sale.id,
    {
      customerId: sale.customerId,
      customerLabel: "",
      warehouseId: sale.warehouseId,
      salespersonId: sale.salespersonId,
      attendedById: sale.attendedById,
      date: dateText(sale.date),
      cfdiUse: sale.cfdiUse,
      shippingMethodId: sale.shippingMethodId,
      deliveryAddressId: null,
      notes: sale.notes,
      lines: inputLines(sale.lines),
    },
    { id: sale.id, shiftId: null },
  );

/** Separa parte de un platillo enviado, en la misma comanda. */
async function splitSent(tx: Tx, id: string, left: Decimal, quantity: string, data: object = {}) {
  const { companyId, orderId, position, name, detail, readyAt } = await tx.kitchenItem.update({
    where: { id },
    data: { quantity: left },
  });
  return tx.kitchenItem.create({
    data: { companyId, orderId, position, name, detail, readyAt, quantity, ...data },
  });
}

/**
 * Pasa productos a una cuenta nueva, que otra persona paga. `quantities` va por id de línea.
 * Las comandas ya enviadas se quedan como estaban.
 */
export function splitBill(ctx: Ctx, id: string, { quantities }: SplitInput) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const { bill, lines, branchId, ...sale } = await lockBill(tx, ctx, id);
    const entries = Object.entries(quantities).filter(([, q]) => Number(q));
    if (!entries.length) throw new UserError("Escribe qué pasa a la otra cuenta.");
    const { type, tableId, name, phone, address, guests, driverId, leftAt } = bill;
    const { _max } = await tx.bill.aggregate({
      _max: { part: true },
      where: {
        ...{ companyId, type, tableId, name },
        sale: { ...open, warehouse: { branchId } },
      },
    });
    const other = await tx.sale.create({
      data: {
        companyId,
        folio: await documentFolio(tx, companyId, "sale", "VTA/", sale.warehouseId),
        orderNumber: await nextOrder(tx, companyId, branchId),
        customerId: sale.customerId,
        customerName: sale.customerName,
        customerTaxId: sale.customerTaxId,
        salespersonId: sale.salespersonId,
        attendedById: sale.attendedById,
        warehouseId: sale.warehouseId,
        date: sale.date,
        cfdiUse: sale.cfdiUse,
        shippingMethodId: sale.shippingMethodId,
        subtotal: 0,
        total: 0,
      },
    });
    await tx.bill.create({
      data: {
        ...{ companyId, saleId: other.id, type, tableId, name, phone, address },
        ...{ driverId, leftAt },
        guests: guests && 1,
        part: (_max.part ?? 1) + 1,
        version: 1,
      },
    });
    const moved: string[] = [];
    let isLeft = lines.length > entries.length;
    for (const [lineId, quantity] of entries) {
      const line = lines.find((l) => l.id === lineId);
      if (!line) throw new UserError("La cuenta cambió. Ábrela de nuevo para ver lo que tiene.");
      const left = line.quantity.minus(quantity);
      if (left.isNegative())
        throw new UserError(`De ${line.name} solo hay ${line.quantity.toFixed()}.`);
      if (left.isZero())
        await tx.saleLine.update({ where: { id: lineId }, data: { saleId: other.id } });
      else {
        isLeft = true;
        const { modifiers, taxes, sentId, ...copy } = line;
        const sent = sentId && (await splitSent(tx, sentId, left, quantity));
        await tx.saleLine.update({ where: { id: lineId }, data: { quantity: left } });
        await tx.saleLine.create({
          data: {
            ...copy,
            id: undefined,
            modifiers: modifiers as Prisma.InputJsonValue,
            taxes: taxes as Prisma.InputJsonValue,
            saleId: other.id,
            quantity,
            sentId: sent ? sent.id : null,
          },
        });
      }
      moved.push(`${new Decimal(quantity).toFixed()} ${line.name}`);
    }
    if (!isLeft) throw new UserError("Deja al menos un producto en esta cuenta.");
    await bump(tx, id, { guests: guests && Math.max(guests - 1, 1) });
    await audit(tx, ctx, "create", "sale", other.id, {
      folio: other.folio,
      splitFrom: sale.folio,
    });
    await audit(tx, ctx, "update", "sale", id, { split: `${moved.join(", ")} a ${other.folio}` });
    for (const saleId of [id, other.id])
      await rewrite(tx, ctx, await lockSale(tx, companyId, saleId));
    return { id: other.id };
  }, LONG);
}

/**
 * Cancela lo enviado a la cocina, todo o en parte. `quantities` va por id de platillo enviado. Lo
 * que ya se preparó sale de las existencias como merma.
 */
export function cancelItems(
  ctx: Ctx,
  id: string,
  { reason, quantities, prepared }: CancelItemsInput,
  confirmed = false,
) {
  const { companyId, userId } = ctx;
  return db.$transaction(async (tx) => {
    const sale = await lockBill(tx, ctx, id);
    const entries = Object.entries(quantities).filter(([, q]) => Number(q));
    if (!entries.length) throw new UserError("Escribe cuánto se cancela.");
    const cancelled: string[] = [];
    const wasted: Parameters<typeof recipesOf>[1] = [];
    for (const [sentId, quantity] of entries) {
      const line = sale.lines.find((l) => l.sentId === sentId);
      if (!line) throw new UserError("La cuenta cambió. Ábrela de nuevo para ver lo que tiene.");
      const left = line.quantity.minus(quantity);
      if (left.isNegative())
        throw new UserError(`De ${line.name} solo hay ${line.quantity.toFixed()}.`);
      const gone = { cancelledAt: new Date(), cancelledById: userId, cancelReason: reason };
      if (left.isZero()) {
        await tx.saleLine.delete({ where: { id: line.id } });
        await tx.kitchenItem.update({ where: { id: sentId }, data: gone });
      } else {
        // Lo cancelado queda aparte, para que la cocina lo vea tachado.
        await splitSent(tx, sentId, left, quantity, gone);
        await tx.saleLine.update({ where: { id: line.id }, data: { quantity: left } });
      }
      cancelled.push(`${new Decimal(quantity).toFixed()} ${line.name}`);
      const item = await tx.kitchenItem.findUniqueOrThrow({
        where: { id: sentId },
        include: { order: true },
      });
      if (prepared || item.readyAt)
        wasted.push({
          productId: line.productId,
          quantity: new Decimal(quantity),
          modifierIds: modifierIds(line),
        });
      await queueKitchen(
        tx,
        companyId,
        { saleId: id, areaId: item.order.areaId, cancelled: reason },
        [{ name: item.name, quantity: new Decimal(quantity).toFixed(), detail: item.detail }],
      );
    }
    const { goods } = await recipesOf(companyId, wasted, tx);
    if (goods.length)
      await postStock(tx, ctx, {
        type: "OUT",
        // Nadie más la usa: si fue un error, se cancela en Inventario.
        automatic: false,
        warehouseId: sale.warehouseId,
        reason: `Merma de ${sale.folio}: ${reason}`,
        lines: goods,
      });
    await audit(tx, ctx, "update", "sale", id, { itemsCancelled: cancelled.join(", "), reason });
    await bump(tx, id);
    const now = await lockSale(tx, companyId, id);
    if (!now.lines.length) {
      if (!confirmed)
        throw new ConfirmError("Ya no queda nada en la cuenta: también se cancelará.");
      return closeEmpty(tx, ctx, id);
    }
    return rewrite(tx, ctx, now);
  }, LONG);
}

/** Descarta una cuenta de la que nada se ha enviado. */
export function cancelBill(ctx: Ctx, id: string, confirmed = false) {
  return db.$transaction(async (tx) => {
    const { lines, folio } = await lockBill(tx, ctx, id);
    if (lines.some((l) => l.sentId))
      throw new UserError("Ya se envió a la cocina. Quien supervisa puede cancelarlo.");
    if (!confirmed) throw new ConfirmError(`Se descartará la cuenta ${folio}.`);
    await tx.sale.update({
      where: { id },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    });
    await audit(tx, ctx, "update", "sale", id, { folio, status: "CANCELLED" });
  });
}

/** "Mesa 2" va antes que "Mesa 10". */
const byName = (a: { position: number; name: string }, b: { position: number; name: string }) =>
  a.position - b.position || a.name.localeCompare(b.name, "es", { numeric: true });

const open = { status: "DRAFT" as const };

type PreparedLine = {
  product: { categoryId: string | null };
  sent: { readyAt: Date | null } | null;
};

/** En qué va la cocina con una cuenta; nada, si no lleva nada que preparar. */
export function kitchenState(
  lines: PreparedLine[],
  areaOf: Awaited<ReturnType<typeof kitchenAreas>>,
) {
  const sent = lines.flatMap((l) => l.sent ?? []);
  if (lines.some((l) => !l.sent && areaOf(l.product.categoryId))) return "UNSENT" as const;
  if (sent.some((i) => !i.readyAt)) return "COOKING" as const;
  return sent.length ? ("READY" as const) : null;
}

/** Cuánto de lo enviado a la cocina ya está listo; nada, si no se ha enviado algo. */
function kitchenProgress(lines: { quantity: Decimal; sent: { readyAt: Date | null } | null }[]) {
  const sum = (rows: typeof lines) => rows.reduce((all, l) => all.plus(l.quantity), new Decimal(0));
  const sent = lines.filter((l) => l.sent);
  const total = sum(sent);
  if (total.isZero()) return null;
  const ready = sum(sent.filter((l) => l.sent!.readyAt));
  return {
    ready: ready.toFixed(),
    total: total.toFixed(),
    // Hacia abajo: 100 % es solo cuando está todo.
    percent: ready.times(100).div(total).floor().toNumber(),
  };
}

export type KitchenProgress = NonNullable<ReturnType<typeof kitchenProgress>>;

/** Mesas de la sucursal activa, y las cuentas para llevar y a domicilio. */
export async function billBoard({ companyId, branchId }: Ctx) {
  const [tables, bills, areaOf] = await Promise.all([
    db.diningTable.findMany({ where: { companyId, branchId, active: true } }),
    db.bill.findMany({
      where: { companyId, sale: { ...open, warehouse: { branchId } } },
      include: {
        table: true,
        driver: true,
        sale: {
          include: {
            attendedBy: { include: { user: true } },
            lines: { include: { sent: true, product: true }, orderBy: { position: "asc" } },
          },
        },
      },
      orderBy: { sale: { createdAt: "asc" } },
    }),
    kitchenAreas(companyId),
  ]);
  const show = ({ sale, ...b }: (typeof bills)[number]) => {
    return {
      id: sale.id,
      tableId: b.tableId,
      order: orderLabel(sale.orderNumber),
      label: billLabel(b),
      /** En su tarjeta: el servicio va aparte del nombre. */
      title: billLabel({ ...b, table: b.table ?? { name: b.name } }),
      service: b.table ? "" : BILL_TYPES[b.type],
      waiter: sale.attendedBy.user.name,
      guests: b.guests,
      total: formatMoney(sale.total),
      minutes: minutesSince(sale.createdAt),
      state: b.leftAt ? ("ON_ROUTE" as const) : kitchenState(sale.lines, areaOf),
      progress: kitchenProgress(sale.lines),
      isSent: sale.lines.some((l) => l.sentId),
      items: sale.lines.map((l) => ({
        ...receiptLine(l),
        quantity: l.quantity.toFixed(),
        state: kitchenState([l], areaOf),
      })),
      /** Solo a domicilio. */
      delivery: b.type === "DELIVERY" && {
        folio: sale.folio,
        name: b.name,
        phone: b.phone && formatPhone(b.phone),
        address: b.address,
        amount: sale.total.toFixed(2),
        driver: b.driver && { id: b.driver.id, name: b.driver.name },
        /** Desde que salió. */
        minutesOut: b.leftAt && minutesSince(b.leftAt),
      },
    };
  };
  const shown = bills.map(show);
  const zones = Map.groupBy(tables.sort(byName), (t) => t.zone);
  return {
    zones: [...zones]
      .sort(([a], [b]) => a.localeCompare(b, "es"))
      .map(([name, tables]) => ({
        name,
        tables: tables.map((t) => ({
          id: t.id,
          name: t.name,
          /** Varias si se dividió. */
          bills: shown.filter((b) => b.tableId === t.id),
        })),
      })),
    others: shown.filter((b) => !b.tableId),
  };
}

export type BillCard = Awaited<ReturnType<typeof billBoard>>["others"][number];

/** Mesas activas a donde se puede cambiar una cuenta. La suya, solo si está dividida. */
export async function tableOptions({ companyId }: Ctx, branchId: string, saleId: string) {
  const tables = await db.diningTable.findMany({
    where: { companyId, branchId, active: true },
    include: { bills: { where: { sale: open } } },
  });
  return tables
    .filter((t) => t.bills.length !== 1 || t.bills[0].saleId !== saleId)
    .sort(byName)
    .map((t) => ({
      value: t.id,
      label: `${t.name}${t.bills.length ? " (ocupada: se juntan)" : ""}`,
    }));
}

/** Mesa libre para abrirle cuenta; si ya tiene, su cuenta. */
export async function getTable({ companyId, branchId }: Ctx, id: string) {
  const t = await db.diningTable.findFirst({
    where: { id, companyId, branchId, active: true },
    include: { bills: { where: { sale: open }, orderBy: { part: "asc" } } },
  });
  return t && { name: t.name, billId: t.bills[0]?.saleId };
}

/** Almacén de una cuenta nueva, o nada si la sucursal no tiene caja de restaurante. */
export const newBillWarehouse = (ctx: Ctx) =>
  billWarehouse(db, ctx).catch((e: unknown) => {
    if (e instanceof UserError) return null;
    throw e;
  });

/** Cuenta abierta de una sucursal donde se trabaja, con lo que necesita su pantalla. */
export async function getBill(ctx: Ctx, id: string) {
  const sale = await db.sale.findFirst({
    where: {
      id,
      companyId: ctx.companyId,
      bill: { isNot: null },
      warehouse: { branchId: { in: ctx.branchIds } },
    },
    include: {
      bill: { include: { table: true } },
      warehouse: { include: { branch: true } },
      attendedBy: { include: { user: true } },
      lines: { orderBy: { position: "asc" }, include: { sent: true } },
    },
  });
  if (!sale) return null;
  const { table, type, tableId, guests, name, phone, address, version, part } = sale.bill!;
  const values = (await getSaleValues(ctx, id))!;
  const bill: BillValues = {
    ...{ type, tableId, name, address, version },
    guests: guests ? String(guests) : "",
    phone: phone ?? "",
  };
  return {
    isOpen: sale.status === "DRAFT",
    isCharged: sale.status === "CONFIRMED",
    folio: sale.folio,
    order: orderLabel(sale.orderNumber),
    progress: kitchenProgress(sale.lines),
    label: billLabel({ type, name, table, part }),
    waiter: sale.attendedBy.user.name,
    branch: sale.warehouse.branch,
    openedAt: formatDateTime(sale.createdAt),
    total: formatMoney(sale.total),
    receipt: sale.lines.map(receiptLine),
    bill,
    values,
    products: await saleProducts(
      ctx,
      values.lines.map((l) => l.productId),
    ),
  };
}
