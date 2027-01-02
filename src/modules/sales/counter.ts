import "server-only";
import { assertBranch, listedBranch, openedBranch } from "@/core/branch";
import { cashShift } from "@/core/cash-shift";
import type { Ctx } from "@/core/context";
import { formatDateTime, today } from "@/core/dates";
import { db, type Tx } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import { contains, pageArgs, type ListParams } from "@/core/list";
import { Decimal, formatMoney } from "@/core/money";
import { PAYMENT_METHODS } from "@/core/payment-methods";
import { can } from "@/core/permissions";
import { audit } from "@/core/audit";
import type { Prisma } from "@/generated/prisma/client";
import { readLabel } from "@/core/devices";
import { openDrawer } from "@/modules/devices";
import { lockOpen, shiftCash } from "@/modules/pos";
import { modifierGroups } from "@/modules/products";
import { billLabel, modifierProblem, orderLabel } from "@/core/menu";
import { nextOrder } from "@/core/sequence";
import { sendNew } from "./kitchen";
import { getSaleValues, lineDetail, saleProducts } from "./queries";
import { queueTicket } from "./receipts";
import type { ChargeInput, TicketInput, TicketReturnInput } from "./schemas";
import {
  confirmIn,
  getsInvoice,
  LIVE,
  lockConfirmed,
  LONG,
  mustCancel,
  returnIn,
  savePayment,
  writeSale,
} from "./service";

/** Mesa bloqueada, con su cuenta abierta si tiene: nadie más la ocupa mientras tanto. */
export async function lockTable(tx: Tx, { companyId }: Ctx, branchId: string, id: string | null) {
  await tx.$queryRaw`SELECT 1 FROM "DiningTable" WHERE "id" = ${id} FOR UPDATE`;
  const table = await tx.diningTable.findFirst({
    where: { id: id ?? "", companyId, branchId, active: true },
    include: { bills: { where: { sale: { status: "DRAFT" } }, orderBy: { part: "asc" } } },
  });
  if (!table) throw new UserError("La mesa no existe o está archivada.");
  return table;
}

/** Una cuenta nueva sale del almacén de la caja de restaurante de la sucursal. */
export async function billWarehouse(tx: Tx, { companyId, branchId }: Ctx) {
  const register = await tx.register.findFirst({
    where: { companyId, active: true, mode: "RESTAURANT", warehouse: { branchId, active: true } },
    include: { warehouse: true },
    orderBy: { name: "asc" },
  });
  if (!register) throw new UserError("Esta sucursal no tiene una caja de restaurante.");
  return register.warehouse;
}

/**
 * Guarda como borrador la venta de una caja o una cuenta. La caja siempre pide turno;
 * una cuenta, solo al cobrarla.
 */
export async function writeTicket(
  tx: Tx,
  ctx: Ctx,
  { id, customerId, lines, bill }: TicketInput,
  charging = false,
) {
  const { companyId, userId } = ctx;
  const date = today();
  // El turno no se cierra hasta que termine la transacción.
  const shiftId = bill && !charging ? null : await cashShift(tx, ctx, date);
  if (!shiftId && (!bill || charging))
    throw new UserError(`Abre tu turno para ${bill ? "cobrar" : "vender"}.`);
  const shift =
    shiftId &&
    (await tx.shift.findUniqueOrThrow({
      where: { id: shiftId },
      include: { warehouse: true, register: true },
    }));
  await tx.$queryRaw`SELECT 1 FROM "Sale" WHERE "id" = ${id} FOR UPDATE`;
  const current = await tx.sale.findFirst({
    where: { id, companyId },
    include: { lines: true, bill: { include: { driver: true } }, warehouse: true },
  });
  if (current && current.status !== "DRAFT")
    throw new UserError(
      `Esta venta ya está ${current.status === "CONFIRMED" ? "cobrada" : "cancelada"}: ${current.folio}.`,
    );
  if (current && !current.shiftId && !current.bill)
    throw new UserError("Esta venta se termina en Ventas.");
  if (current && !current.bill !== !bill) throw new UserError("Ábrela de nuevo para seguirla.");
  if (bill && bill.version !== (current?.bill?.version ?? 0))
    throw new UserError("Otro equipo cambió esta cuenta. Ábrela de nuevo para ver lo que tiene.");
  if (!charging && current?.bill?.leftAt)
    throw new UserError(
      `${current.bill.driver!.name} ya lleva esta cuenta. Para cambiarla, márcala como no entregada en Domicilios.`,
    );
  const warehouse =
    (shift && shift.warehouse) || current?.warehouse || (await billWarehouse(tx, ctx));
  if (bill?.type === "TABLE" && !current) {
    const table = await lockTable(tx, ctx, warehouse.branchId, bill.tableId);
    if (table.bills.length) throw new UserError(`${table.name} ya tiene una cuenta abierta.`);
  }
  const isRestaurant = !!bill || (!!shift && shift.register.mode === "RESTAURANT");

  const customer = await tx.contact.findFirst({
    where: { id: customerId, companyId, active: true, isCustomer: true },
    include: { salesperson: true },
  });
  if (!customer) throw new UserError("El cliente no existe o está archivado.");
  // Un precio de otra lista ya autorizado se conserva, como los escritos a mano.
  const kept = current?.customerId === customerId ? current.lines : [];
  const isOwn = (l: TicketInput["lines"][number]) =>
    l.source === "manual" ||
    l.source === (customer.priceListId ?? "base") ||
    kept.some((k) => k.productId === l.productId && (k.priceListId ?? "base") === l.source);
  if (!can(ctx.permissions, "sale.price") && !lines.every(isOwn))
    throw new UserError("No tienes permiso para cambiar el precio.");

  if (isRestaurant) {
    const ids = lines.map((l) => l.productId);
    const groupsOf = await modifierGroups(companyId, ids, tx);
    for (const l of lines) {
      const problem = !l.sent && modifierProblem(groupsOf(l.productId), l.modifiers);
      if (problem) throw new UserError(`${l.productLabel}: ${problem}`);
    }
  }

  const counter = await tx.shippingMethod.findFirst({
    where: { companyId, type: "IN_STORE", active: true },
    orderBy: { name: "asc" },
  });
  if (!counter)
    throw new UserError(
      "Falta una forma de envío de tipo Cliente aquí. Créala en Ventas › Configuración.",
    );
  const me = await tx.membership.findUniqueOrThrow({
    where: { userId_companyId: { userId, companyId } },
  });
  // Una cuenta es de quien la abrió, aunque otro la cambie o la cobre.
  const attendedById = (bill && current?.attendedById) || me.id;
  const sale = await writeSale(
    tx,
    // La sucursal es la de la caja, aunque arriba haya otra activa.
    { ...ctx, branchId: warehouse.branchId },
    current && id,
    {
      customerId,
      customerLabel: "",
      warehouseId: warehouse.id,
      salespersonId: customer.salesperson?.active ? customer.salesperson.id : attendedById,
      attendedById,
      date,
      cfdiUse: current?.cfdiUse ?? customer.cfdiUse,
      shippingMethodId: counter.id,
      deliveryAddressId: null,
      notes: current?.notes ?? "",
      lines,
    },
    { id, shiftId: shiftId || null },
  );
  if (isRestaurant && !current?.orderNumber)
    await tx.sale.update({
      where: { id },
      data: { orderNumber: await nextOrder(tx, companyId, warehouse.branchId) },
    });
  if (bill) {
    const { type, tableId, version, ...details } = bill;
    await tx.bill.upsert({
      where: { saleId: id },
      // De mesa solo se cambia con su propia acción.
      update: { ...details, version: { increment: 1 } },
      create: {
        ...details,
        companyId,
        saleId: id,
        type,
        tableId: type === "TABLE" ? tableId : null,
        version: version + 1,
      },
    });
  }
  return { sale, shiftId, isRestaurant, registerId: shift ? shift.registerId : null };
}

/** Deja la venta pendiente para retomarla después, en cualquier caja de la sucursal. */
export const parkSale = (ctx: Ctx, input: TicketInput) =>
  db.$transaction(async (tx) => (await writeTicket(tx, ctx, input)).sale, LONG);

/**
 * Lo que entra de cada forma de pago: el efectivo cubre lo que falta y el resto es cambio.
 * Cada importe incluye su propina, que va aparte de lo cobrado.
 */
function settle(total: Decimal, input: ChargeInput["payments"]) {
  const rows = input.map((p) => ({
    ...p,
    amount: new Decimal(p.amount).minus(p.tip),
    tip: new Decimal(p.tip),
  }));
  const sum = (list: typeof rows, key: "amount" | "tip" = "amount") =>
    list.reduce((all, p) => all.plus(p[key]), new Decimal(0));
  const inCash = rows.filter((p) => p.method === "CASH");
  const others = rows.filter((p) => p.method !== "CASH");
  if (others.some((p) => p.amount.isNegative()))
    throw new UserError("La propina no puede pasar del importe de su pago.");
  const received = sum(inCash);
  const cash = total.minus(sum(others));
  if (cash.isNegative())
    throw new UserError(
      `Solo el efectivo da cambio: lo demás pasa del total, ${formatMoney(total)}.`,
    );
  if (received.lessThan(cash))
    throw new UserError(`Faltan ${formatMoney(cash.minus(received))} por cobrar.`);
  const cashTip = sum(inCash, "tip");
  return {
    payments: [
      ...others.map(({ method, reference, amount }) => ({
        ...{ method, reference, amount },
        received: null,
      })),
      { method: "CASH" as const, reference: "", amount: cash, received },
    ].filter((p) => !p.amount.isZero()),
    tips: [
      ...others.map(({ method, tip }) => ({ method, amount: tip, received: null })),
      {
        method: "CASH" as const,
        amount: cashTip,
        // Si además pagó en efectivo, el cambio ya cuenta ahí.
        received: cash.isZero() ? cashTip.plus(received) : null,
      },
    ].filter((t) => !t.amount.isZero()),
  };
}

/** Venta, salida de mercancía y cobro se guardan juntos, o nada. */
export function chargeSale(ctx: Ctx, input: ChargeInput, confirmed = false) {
  return db.$transaction(async (tx) => {
    const { sale, shiftId, isRestaurant, registerId } = await writeTicket(tx, ctx, input, true);
    if (!sale.total.equals(input.total))
      throw new UserError(
        `Los precios cambiaron: el total ahora es ${formatMoney(sale.total)}. Revisa y vuelve a cobrar.`,
      );
    const { payments, tips } = settle(sale.total, input.payments);
    await confirmIn(tx, ctx, sale.id, confirmed, true);
    for (const { amount, received, ...payment } of payments)
      await savePayment(tx, ctx, sale, { ...payment, date: today() }, [{ sale, amount }], {
        shiftId: shiftId!,
        received,
      });
    if (tips.length) {
      await tx.tip.createMany({
        data: tips.map((t) => ({
          ...t,
          companyId: ctx.companyId,
          saleId: sale.id,
          shiftId: shiftId!,
        })),
      });
      await audit(tx, ctx, "update", "sale", sale.id, {
        tip: tips.map((t) => `${formatMoney(t.amount)} ${PAYMENT_METHODS[t.method]}`).join(", "),
      });
    }
    if (isRestaurant) await sendNew(tx, ctx, sale.id);
    if ([...payments, ...tips].some((p) => p.method === "CASH"))
      await openDrawer(tx, ctx.companyId, registerId!, sale.folio);
    await queueTicket(tx, ctx, sale.id, registerId!);
    return sale;
  }, LONG);
}

/** Venta cobrada en una caja de la sucursal, bloqueada. */
async function lockTicket(tx: Tx, ctx: Ctx, id: string) {
  const sale = await lockConfirmed(tx, ctx.companyId, id);
  if (!sale.shiftId) throw new UserError("Esta venta no se hizo en una caja: búscala en Ventas.");
  await assertBranch(tx, ctx, sale.warehouseId);
  return sale;
}

/** Pasa una venta de Público en general a quien pide factura. No cambia precios ni cobros. */
export function changeCustomer(ctx: Ctx, id: string, customerId: string) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const sale = await lockTicket(tx, ctx, id);
    const from = await tx.contact.findUniqueOrThrow({ where: { id: sale.customerId } });
    if (!from.isGeneric)
      throw new UserError("Solo se cambia el cliente de una venta a Público en general.");
    if (sale.balance.greaterThan(0))
      throw new UserError("La venta debe estar pagada para cambiar de cliente.");
    const invoice = await tx.saleInvoice.findFirst({
      where: { companyId, ...LIVE, OR: [{ saleId: id }, { sales: { some: { saleId: id } } }] },
    });
    if (invoice) throw mustCancel(invoice.folio);
    const customer = await tx.contact.findFirst({
      where: { id: customerId, companyId, active: true, isCustomer: true },
    });
    if (!customer) throw new UserError("El cliente no existe o está archivado.");
    if (!getsInvoice(customer.taxId))
      throw new UserError(
        `${customer.name} no tiene RFC. Complétalo en Contactos para facturarle.`,
      );
    const payments = await tx.payment.findMany({
      where: { companyId, cancelledAt: null, lines: { some: { saleId: id } } },
      include: { lines: true },
    });
    const shared = payments.find((p) => p.lines.length > 1);
    if (shared)
      throw new UserError(
        `${shared.folio} también cubre otras ventas de ${from.name}. Anúlalo primero.`,
      );
    const data = { customerId, customerName: customer.legalName ?? customer.name };
    await tx.payment.updateMany({
      where: { companyId, id: { in: payments.map((p) => p.id) } },
      data,
    });
    await tx.sale.update({
      where: { id },
      data: { ...data, customerTaxId: customer.taxId, cfdiUse: customer.cfdiUse },
    });
    await audit(tx, ctx, "update", "sale", id, { folio: sale.folio, customerId });
    return { id };
  });
}

/** Devolución en la caja: la mercancía entra a su almacén y lo pagado sale del turno elegido. */
export function returnTicket(
  ctx: Ctx,
  id: string,
  { shiftId, method, reference, ...input }: TicketReturnInput,
  confirmed = false,
) {
  return db.$transaction(async (tx) => {
    const sale = await lockTicket(tx, ctx, id);
    const shift = await lockOpen(tx, ctx, shiftId, { supervisor: true });
    const done = await returnIn(tx, ctx, id, {
      ...input,
      warehouseId: shift.warehouseId,
      locationId: "",
    });
    // Si aún debía algo, primero baja lo que debe.
    const credit = done.total.minus(sale.balance);
    const refund = Decimal.max(Decimal.min(credit, done.total), 0);
    if (refund.isPositive() && !refund.isZero()) {
      if (method === "CASH" && (await shiftCash(tx, shift)).expected.lessThan(refund))
        throw new UserError(
          `En la caja no hay ${formatMoney(refund)} en efectivo. Registra una entrada o reembolsa de otra forma.`,
        );
      await savePayment(
        tx,
        ctx,
        sale,
        { date: today(), method, reference },
        [{ sale, amount: refund.negated() }],
        { shiftId, received: null },
      );
      if (method === "CASH")
        await openDrawer(tx, ctx.companyId, shift.registerId, `Reembolso ${sale.folio}`);
    }
    if (!confirmed)
      throw new ConfirmError(
        refund.isZero()
          ? `Se devolverán ${formatMoney(done.total)} de mercancía. No hay nada que reembolsar.`
          : `Se reembolsarán ${formatMoney(refund)} en ${PAYMENT_METHODS[method].toLowerCase()} del turno ${shift.folio}.`,
      );
    return done;
  }, LONG);
}

/** Abre una venta de caja por su folio; con solo el número, el de la sucursal activa. */
export async function findTicket(ctx: Ctx, text: string) {
  const { companyId, branchId } = ctx;
  const { code } = await db.branch.findUniqueOrThrow({ where: { id: branchId } });
  const folio = /^\d+$/.test(text) ? `${code}/VTA/${text.padStart(5, "0")}` : text;
  const sale = await db.sale.findFirst({
    where: {
      companyId,
      folio: { equals: folio, mode: "insensitive" },
      shiftId: { not: null },
      warehouse: openedBranch(ctx),
    },
  });
  if (!sale) throw new UserError(`No hay una venta de caja con el folio ${folio}.`);
  return sale;
}

const MAX_FOUND = 12;

/** Productos para la caja: solo el del código, si coincide exacto; si no, los que se parecen. */
export async function counterProducts(ctx: Ctx, q: string) {
  const text = q.trim();
  const sellable = { companyId: ctx.companyId, active: true, isSold: true };
  const same = await db.product.findMany({
    where: {
      ...sellable,
      OR: [{ barcode: text }, { sku: { equals: text, mode: "insensitive" } }],
    },
  });
  let exact = same.find((p) => p.barcode === text) ?? same.at(0);
  // La etiqueta de una báscula trae la clave del producto y su peso o importe.
  const { labelFormat } = await db.company.findUniqueOrThrow({ where: { id: ctx.companyId } });
  const label = exact ? null : readLabel(labelFormat, text);
  if (label) {
    const keys = [label.key, String(Number(label.key))];
    exact =
      (await db.product.findFirst({
        where: { ...sellable, OR: [{ sku: { in: keys } }, { barcode: { in: keys } }] },
        orderBy: { id: "asc" },
      })) ?? undefined;
  }
  const found = exact
    ? [exact]
    : await db.product.findMany({
        where: { ...sellable, OR: [{ name: contains(text) }, { sku: contains(text) }] },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: MAX_FOUND,
      });
  const data = await saleProducts(
    ctx,
    found.map((p) => p.id),
  );
  return {
    exact: !!exact,
    /** Peso o importe que trae la etiqueta. */
    label: exact ? label : null,
    products: found.map((p) => ({
      ...data.find((d) => d.id === p.id)!,
      label: `${p.name} · ${p.sku}`,
    })),
  };
}

/** Público en general: con él nace cada venta de la caja. */
export const genericCustomer = ({ companyId }: Ctx) =>
  db.contact.findFirstOrThrow({
    where: { companyId, isGeneric: true },
    select: { id: true, name: true },
  });

/** Ventas a medias de las cajas de la sucursal. */
const pending = (ctx: Ctx): Prisma.SaleWhereInput => ({
  companyId: ctx.companyId,
  status: "DRAFT",
  shiftId: { not: null },
  warehouse: listedBranch(ctx),
});

export const countPending = (ctx: Ctx) => db.sale.count({ where: pending(ctx) });

export async function listPending(ctx: Ctx, params: ListParams) {
  const { q } = params;
  const where: Prisma.SaleWhereInput = {
    ...pending(ctx),
    ...(q && { OR: [{ folio: contains(q) }, { customerName: contains(q) }] }),
  };
  const [rows, total] = await Promise.all([
    db.sale.findMany({
      where,
      include: { attendedBy: { include: { user: true } }, _count: { select: { lines: true } } },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      ...pageArgs(params),
    }),
    db.sale.count({ where }),
  ]);
  return {
    rows: rows.map((s) => ({
      id: s.id,
      folio: s.folio,
      savedAt: formatDateTime(s.updatedAt),
      customer: s.customerName,
      cashier: s.attendedBy.user.name,
      products: s._count.lines,
      total: formatMoney(s.total),
    })),
    total,
  };
}

/** Las ve cualquier caja de la sucursal. Las cobradas de otro cajero se encuentran por su folio. */
const visibleTicket = (ctx: Ctx, id: string): Prisma.SaleWhereInput => ({
  id,
  companyId: ctx.companyId,
  shiftId: { not: null },
  warehouse: openedBranch(ctx),
});

/** Una venta pendiente con lo que necesita la pantalla para seguirla. */
export async function getPending(ctx: Ctx, id: string) {
  const sale = await db.sale.findFirst({ where: { ...visibleTicket(ctx, id), status: "DRAFT" } });
  const values = sale && (await getSaleValues(ctx, id));
  return (
    values && {
      folio: sale.folio,
      values,
      products: await saleProducts(
        ctx,
        values.lines.map((l) => l.productId),
      ),
    }
  );
}

type ReceiptLine = Prisma.SaleLineGetPayload<object>;

/** Línea como se imprime para el cliente. El precio lleva impuestos. */
export const receiptLine = (l: ReceiptLine) => ({
  id: l.id,
  name: l.lotCode ? `${l.name} · ${l.lotCode}` : l.name,
  detail: lineDetail(l),
  quantity: `${l.quantity.toFixed()} ${l.symbol}`,
  price: formatMoney(l.total.div(l.quantity).toDecimalPlaces(2)),
  discount: l.discount.isZero() ? "" : `${l.discount.toFixed()} %`,
  total: formatMoney(l.total),
});

/** Venta cobrada en caja, con lo que va en el ticket. Los precios llevan impuestos. */
export async function getTicket(ctx: Ctx, id: string, tx: Tx = db) {
  const s = await tx.sale.findFirst({
    where: { ...visibleTicket(ctx, id), confirmedAt: { not: null } },
    include: {
      warehouse: { include: { branch: true } },
      customer: { select: { isGeneric: true } },
      attendedBy: { include: { user: true } },
      shift: { include: { register: true, cashier: true } },
      bill: { include: { table: true } },
      lines: {
        orderBy: { position: "asc" },
        include: {
          product: { include: { unit: true } },
          returns: { where: { return: { cancelledAt: null } } },
        },
      },
      returns: { where: { cancelledAt: null }, orderBy: { createdAt: "asc" } },
      payments: { include: { payment: true }, orderBy: { payment: { createdAt: "asc" } } },
      tips: { where: { cancelledAt: null }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!s) return null;
  const taxes = new Map<string, Decimal>();
  for (const l of s.lines)
    for (const t of l.taxes as { name: string; amount: string }[])
      taxes.set(t.name, new Decimal(t.amount).plus(taxes.get(t.name) ?? 0));
  // Solo lo que se cobró en la caja: un reembolso posterior no es de este ticket.
  const live = s.payments.map((l) => l.payment).filter((p) => !p.cancelledAt);
  const payments = live.filter((p) => p.shiftId === s.shiftId && p.amount.isPositive());
  const sumOf = (amounts: Decimal[]) => amounts.reduce((a, b) => a.plus(b), new Decimal(0));
  const paid = [...payments, ...s.tips];
  const change = sumOf(paid.map((p) => (p.received ?? p.amount).minus(p.amount)));
  const tip = sumOf(s.tips.map((t) => t.amount));
  return {
    folio: s.folio,
    order: orderLabel(s.orderNumber),
    cancelled: s.status === "CANCELLED",
    paid: !s.balance.greaterThan(0),
    at: formatDateTime(s.confirmedAt!),
    branch: s.warehouse.branch,
    register: s.shift!.register.name,
    cashier: s.shift!.cashier.name,
    bill: s.bill && billLabel(s.bill),
    waiter: s.bill && s.attendedBy.user.name,
    customer: s.customerName,
    /** El nombre del público en general no le dice nada al cliente. */
    isGeneric: s.customer.isGeneric,
    customerTaxId: s.customerTaxId,
    lines: s.lines.map((l) => ({
      ...receiptLine(l),
      /** Lo que aún se puede devolver. */
      left: l.returns.reduce((sum, r) => sum.minus(r.quantity), l.quantity).toFixed(),
      decimals: l.product.unit.allowsDecimals,
    })),
    returns: s.returns.map((r) => ({
      id: r.id,
      folio: r.folio,
      at: formatDateTime(r.createdAt),
      reason: r.reason,
      total: formatMoney(r.total),
    })),
    refunds: live
      .filter((p) => p.amount.isNegative())
      .map((p) => ({
        id: p.id,
        folio: p.folio,
        at: formatDateTime(p.createdAt),
        method: PAYMENT_METHODS[p.method],
        amount: formatMoney(p.amount.abs()),
      })),
    /** Con la que más pagó: se propone para reembolsar. */
    method: [...payments].sort((x, y) => y.amount.comparedTo(x.amount))[0]?.method ?? "CASH",
    taxes: [...taxes].map(([name, amount]) => ({ name, amount: formatMoney(amount) })),
    total: formatMoney(s.total),
    tip: tip.isZero() ? null : formatMoney(tip),
    /** Lo que entregó en cada forma de pago, con su propina. */
    payments: [...Map.groupBy(paid, (p) => p.method)].map(([method, rows]) => ({
      name: PAYMENT_METHODS[method],
      amount: formatMoney(sumOf(rows.map((p) => p.received ?? p.amount))),
    })),
    change: formatMoney(change),
  };
}

/** Marca la primera impresión del ticket; `false` si esta ya es una copia. */
export const takeOriginal = async (ctx: Ctx, id: string, tx: Tx = db) =>
  (
    await tx.sale.updateMany({
      where: { ...visibleTicket(ctx, id), confirmedAt: { not: null }, ticketAt: null },
      data: { ticketAt: new Date() },
    })
  ).count > 0;
