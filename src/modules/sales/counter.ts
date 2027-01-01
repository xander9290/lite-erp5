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
import { lockOpen, shiftCash } from "@/modules/pos";
import { getSaleValues, saleProducts } from "./queries";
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

/** Guarda la venta de una caja como borrador, en el almacén de la caja. */
async function writeTicket(tx: Tx, ctx: Ctx, { id, customerId, lines }: TicketInput) {
  const { companyId, userId } = ctx;
  const date = today();
  // El turno no se cierra hasta que termine la transacción.
  const shiftId = await cashShift(tx, ctx, date);
  if (!shiftId) throw new UserError("Abre tu turno para vender.");
  const { warehouse } = await tx.shift.findUniqueOrThrow({
    where: { id: shiftId },
    include: { warehouse: true },
  });
  const current = await tx.sale.findFirst({ where: { id, companyId }, include: { lines: true } });
  if (current && current.status !== "DRAFT")
    throw new UserError(
      `Esta venta ya está ${current.status === "CONFIRMED" ? "cobrada" : "cancelada"}: ${current.folio}.`,
    );
  if (current && !current.shiftId) throw new UserError("Esta venta se termina en Ventas.");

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
  return {
    shiftId,
    sale: await writeSale(
      tx,
      // La sucursal es la de la caja, aunque arriba haya otra activa.
      { ...ctx, branchId: warehouse.branchId },
      current && id,
      {
        customerId,
        customerLabel: "",
        warehouseId: warehouse.id,
        salespersonId: customer.salesperson?.active ? customer.salesperson.id : me.id,
        attendedById: me.id,
        date,
        cfdiUse: current?.cfdiUse ?? customer.cfdiUse,
        shippingMethodId: counter.id,
        deliveryAddressId: null,
        notes: current?.notes ?? "",
        lines,
      },
      { id, shiftId },
    ),
  };
}

/** Deja la venta pendiente para retomarla después, en cualquier caja de la sucursal. */
export const parkSale = (ctx: Ctx, input: TicketInput) =>
  db.$transaction(async (tx) => (await writeTicket(tx, ctx, input)).sale, LONG);

/** Lo que entra de cada forma de pago: el efectivo cubre lo que falta y el resto es cambio. */
function settle(total: Decimal, payments: ChargeInput["payments"]) {
  const sum = (rows: ChargeInput["payments"]) =>
    rows.reduce((all, p) => all.plus(p.amount), new Decimal(0));
  const received = sum(payments.filter((p) => p.method === "CASH"));
  const others = payments.filter((p) => p.method !== "CASH");
  const cash = total.minus(sum(others));
  if (cash.isNegative())
    throw new UserError(
      `Solo el efectivo da cambio: lo demás pasa del total, ${formatMoney(total)}.`,
    );
  if (received.lessThan(cash))
    throw new UserError(`Faltan ${formatMoney(cash.minus(received))} por cobrar.`);
  return [
    ...others.map((p) => ({ ...p, amount: new Decimal(p.amount), received: null })),
    ...(cash.isZero() ? [] : [{ method: "CASH" as const, reference: "", amount: cash, received }]),
  ];
}

/** Venta, salida de mercancía y cobro se guardan juntos, o nada. */
export function chargeSale(ctx: Ctx, input: ChargeInput, confirmed = false) {
  return db.$transaction(async (tx) => {
    const { sale, shiftId } = await writeTicket(tx, ctx, input);
    if (!sale.total.equals(input.total))
      throw new UserError(
        `Los precios cambiaron: el total ahora es ${formatMoney(sale.total)}. Revisa y vuelve a cobrar.`,
      );
    const payments = settle(sale.total, input.payments);
    await confirmIn(tx, ctx, sale.id, confirmed, true);
    for (const { amount, received, ...payment } of payments)
      await savePayment(tx, ctx, sale, { ...payment, date: today() }, [{ sale, amount }], {
        shiftId,
        received,
      });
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
  const exact = same.find((p) => p.barcode === text) ?? same[0];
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

/** Venta cobrada en caja, con lo que va en el ticket. Los precios llevan impuestos. */
export async function getTicket(ctx: Ctx, id: string) {
  const s = await db.sale.findFirst({
    where: { ...visibleTicket(ctx, id), confirmedAt: { not: null } },
    include: {
      warehouse: { include: { branch: true } },
      customer: { select: { isGeneric: true } },
      attendedBy: { include: { user: true } },
      shift: { include: { register: true } },
      lines: {
        orderBy: { position: "asc" },
        include: {
          product: { include: { unit: true } },
          returns: { where: { return: { cancelledAt: null } } },
        },
      },
      returns: { where: { cancelledAt: null }, orderBy: { createdAt: "asc" } },
      payments: { include: { payment: true }, orderBy: { payment: { createdAt: "asc" } } },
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
  const change = payments.reduce(
    (sum, p) => (p.received ? sum.plus(p.received).minus(p.amount) : sum),
    new Decimal(0),
  );
  return {
    folio: s.folio,
    cancelled: s.status === "CANCELLED",
    paid: !s.balance.greaterThan(0),
    at: formatDateTime(s.confirmedAt!),
    branch: s.warehouse.branch,
    register: s.shift!.register.name,
    cashier: s.attendedBy.user.name,
    customer: s.customerName,
    /** El nombre del público en general no le dice nada al cliente. */
    isGeneric: s.customer.isGeneric,
    customerTaxId: s.customerTaxId,
    lines: s.lines.map((l) => ({
      id: l.id,
      name: l.lotCode ? `${l.name} · ${l.lotCode}` : l.name,
      quantity: `${l.quantity.toFixed()} ${l.symbol}`,
      price: formatMoney(l.total.div(l.quantity).toDecimalPlaces(2)),
      discount: l.discount.isZero() ? "" : `${l.discount.toFixed()} %`,
      total: formatMoney(l.total),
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
    payments: payments.map((p) => ({
      id: p.id,
      name: PAYMENT_METHODS[p.method],
      amount: formatMoney(p.received ?? p.amount),
    })),
    change: formatMoney(change),
  };
}

/** Marca la primera impresión del ticket; `false` si esta ya es una copia. */
export const takeOriginal = async (ctx: Ctx, id: string) =>
  (
    await db.sale.updateMany({
      where: { ...visibleTicket(ctx, id), confirmedAt: { not: null }, ticketAt: null },
      data: { ticketAt: new Date() },
    })
  ).count > 0;
