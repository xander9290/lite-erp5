import "server-only";
import { sumLines } from "@/core/amounts";
import { audit } from "@/core/audit";
import { assertBranch, assertWarehouse } from "@/core/branch";
import { cashShift } from "@/core/cash-shift";
import type { Ctx } from "@/core/context";
import { db, type Tx } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import { Decimal, formatMoney } from "@/core/money";
import { chosenModifiers, modifierProblem } from "@/core/menu";
import { can } from "@/core/permissions";
import { documentFolio } from "@/core/sequence";
import type { Prisma } from "@/generated/prisma/client";
import { addressText, SHIPPING_TYPES, type Address } from "@/core/shipping";
import { GENERIC_TAX_IDS } from "@/modules/contacts";
import { cancelStock, postStock, reserveStock } from "@/modules/inventory";
import { modifierGroups, recipesOf } from "@/modules/products";
import { priceOptions } from "@/modules/price-lists";
import { priceLines } from "./pricing";
import type { CollectInput, PaymentInput, ReturnValues, SaleInput } from "./schemas";

export const LONG = { timeout: 30_000 };

export async function lockSale(tx: Tx, companyId: string, id: string) {
  await tx.$queryRaw`SELECT 1 FROM "Sale" WHERE "id" = ${id} FOR UPDATE`;
  const sale = await tx.sale.findFirst({
    where: { id, companyId },
    include: { lines: { orderBy: { position: "asc" } }, bill: true },
  });
  if (!sale) throw new UserError("La venta no existe.");
  return sale;
}

/** Mientras no se cobre, una cuenta de restaurante solo se mueve desde su pantalla. */
const isBill = (folio: string) =>
  new UserError(`${folio} es una cuenta de restaurante: ábrela en Cuentas.`);

type InputLine = SaleInput["lines"][number];

/** Valida los productos y calcula las líneas con los precios e impuestos actuales. */
async function buildLines(tx: Tx, companyId: string, lines: InputLine[]) {
  const products = await tx.product.findMany({
    where: { companyId, id: { in: lines.map((l) => l.productId) } },
    include: { unit: true, taxes: { include: { tax: true } } },
  });
  const prices = await priceOptions(companyId, products, tx);
  const groupsOf = await modifierGroups(
    companyId,
    products.map((p) => p.id),
    tx,
  );
  const priced = priceLines(
    lines,
    new Map(
      products.map((p) => [
        p.id,
        {
          id: p.id,
          prices: prices.get(p.id)!,
          taxes: p.taxes.map(({ tax }) => ({ ...tax, rate: tax.rate.toFixed() })),
          groups: groupsOf(p.id),
        },
      ]),
    ),
  );
  const rows = lines.map((line, position) => {
    const p = products.find((x) => x.id === line.productId);
    if (!p) throw new UserError("Un producto no existe.");
    if (!p.active && !line.sent) throw new UserError(`${p.name} está archivado.`);
    if (!p.isSold && !line.sent) throw new UserError(`${p.name} no está marcado para venderse.`);
    if (!p.unit.allowsDecimals && !new Decimal(line.quantity).isInteger())
      throw new UserError(`${p.name}: ${p.unit.name} solo permite cantidades enteras.`);
    const amounts = priced[position];
    if (!amounts) throw new UserError(`${p.name}: esa lista de precios ya no está activa.`);
    const groups = groupsOf(p.id);
    const modifiers = line.sent?.modifiers ?? chosenModifiers(groups, line.modifiers);
    if (modifiers.length !== new Set(line.modifiers).size)
      throw new UserError(`${p.name}: un modificador ya no está disponible. Elígelos de nuevo.`);
    const problem = !line.sent && modifierProblem(groups, line.modifiers, false);
    if (problem) throw new UserError(`${p.name}: ${problem}`);
    const manual = line.source === "manual";
    const source = manual ? "MANUAL" : line.source === "base" ? "BASE" : "LIST";
    return {
      position,
      productId: p.id,
      name: p.name,
      sku: p.sku,
      symbol: p.unit.symbol,
      movesStock: p.type === "GOOD",
      quantity: new Decimal(line.quantity),
      source,
      priceListId: source === "LIST" ? line.source : null,
      sourceName: amounts.sourceName,
      unitPrice: amounts.unitPrice,
      extraPrice: amounts.extraPrice,
      modifiers,
      note: line.note,
      sentId: line.sent?.id ?? null,
      discount: new Decimal(line.discount),
      lotCode: line.lotCode || null,
      subtotal: amounts.subtotal,
      taxes: amounts.taxes.map((t, i) => ({
        ...t,
        taxId: p.taxes[i].taxId,
        rate: p.taxes[i].tax.rate.toFixed(),
      })),
      total: amounts.total,
    } as const;
  });
  return { rows, netPrices: priced.map((l) => l!.netPrice), ...sumLines(priced) };
}

type Row = Awaited<ReturnType<typeof buildLines>>["rows"][number];

/** Reemplaza las líneas; `costs`, en su orden, guarda el costo al confirmar, que se actualiza al surtir. */
async function writeLines(
  tx: Tx,
  companyId: string,
  saleId: string,
  rows: Row[],
  costs?: Decimal[],
) {
  await tx.saleLine.deleteMany({ where: { saleId, companyId } });
  await tx.saleLine.createMany({
    data: rows.map(({ taxes, ...row }) => ({
      ...row,
      companyId,
      saleId,
      unitCost: costs?.[row.position] ?? 0,
      taxes: taxes.map((t) => ({ ...t, amount: t.amount.toFixed(2) })),
    })),
  });
}

/** El precio sin los extras de sus modificadores. */
export const basePrice = (l: { unitPrice: Decimal; extraPrice: Decimal }) =>
  l.unitPrice.minus(l.extraPrice);

/** Ids de los modificadores de una línea guardada. */
export const modifierIds = (l: { modifiers: unknown }) =>
  (l.modifiers as { id: string }[]).map((m) => m.id);

type SavedLine = Awaited<ReturnType<typeof lockSale>>["lines"][number];

/** Lo que ya se envió a la cocina, como se envió. */
const sentCopy = (l: SavedLine) =>
  l.sentId
    ? {
        id: l.sentId,
        modifiers: l.modifiers as { id: string; name: string; price: string }[],
        ready: false,
      }
    : undefined;

/** Líneas guardadas con la forma en que se capturan, para volver a calcularlas. */
export const inputLines = (lines: SavedLine[]): InputLine[] =>
  lines.map((l) => ({
    productId: l.productId,
    productLabel: l.name,
    quantity: l.quantity.toFixed(),
    source: l.source === "MANUAL" ? "manual" : (l.priceListId ?? "base"),
    unitPrice: basePrice(l).toFixed(),
    discount: l.discount.toFixed(),
    lotCode: l.lotCode ?? "",
    modifiers: modifierIds(l),
    note: l.note,
    sent: sentCopy(l),
  }));

/** Lo enviado a la cocina no se edita: solo pueden cambiar su precio y descuento. */
function keepSent(current: SavedLine[], lines: InputLine[]) {
  const pending = new Map(current.filter((l) => l.sentId).map((l) => [l.sentId!, l]));
  const kept = lines.map((line) => {
    if (!line.sent) return line;
    const saved = pending.get(line.sent.id);
    if (!saved || saved.productId !== line.productId || !saved.quantity.equals(line.quantity))
      throw new UserError(`${line.productLabel}: lo enviado a la cocina no se edita.`);
    pending.delete(line.sent.id);
    return {
      ...line,
      modifiers: modifierIds(saved),
      note: saved.note,
      sent: sentCopy(saved),
    };
  });
  for (const { name } of pending.values())
    throw new UserError(`${name}: ya se envió a la cocina. Quien supervisa puede cancelarlo.`);
  return kept;
}

/** Un precio libre o descuento ya autorizado se conserva si no cambió nada de su línea. */
function checkFreePrices(
  lines: InputLine[],
  current: {
    source: string;
    productId: string;
    quantity: Decimal;
    unitPrice: Decimal;
    extraPrice: Decimal;
    discount: Decimal;
  }[],
) {
  const kept = [...current];
  for (const line of lines) {
    const manual = line.source === "manual";
    if (!manual && Number(line.discount) === 0) continue;
    const i = kept.findIndex(
      (k) =>
        k.productId === line.productId &&
        k.quantity.equals(line.quantity) &&
        k.discount.equals(line.discount) &&
        (manual
          ? k.source === "MANUAL" && basePrice(k).equals(line.unitPrice)
          : k.source !== "MANUAL"),
    );
    if (i < 0) throw new UserError("No tienes permiso para escribir precios ni descuentos.");
    kept.splice(i, 1);
  }
}

/** Direcciones de un cliente donde se le puede entregar. */
export const deliverable = {
  kind: { in: ["DELIVERY", "BOTH"] },
} satisfies Prisma.ContactAddressWhereInput;

/** Revisa la forma de envío y su dirección; sin logística no se guarda dirección. */
async function delivery(
  tx: Tx,
  companyId: string,
  { customerId, shippingMethodId, deliveryAddressId }: SaleInput,
  current: string | null | undefined,
) {
  const method =
    shippingMethodId &&
    (await tx.shippingMethod.findFirst({ where: { id: shippingMethodId, companyId } }));
  if (shippingMethodId && (!method || (!method.active && current !== shippingMethodId)))
    throw new UserError("La forma de envío no existe o está archivada.");
  const address =
    method && SHIPPING_TYPES[method.type].logistic && deliveryAddressId
      ? await tx.contactAddress.findFirst({
          where: { id: deliveryAddressId, contactId: customerId, ...deliverable },
        })
      : null;
  if (method && SHIPPING_TYPES[method.type].logistic && deliveryAddressId && !address)
    throw new UserError("La dirección ya no es de entrega de este cliente. Elige otra.");
  return { shippingMethodId, address };
}

/** Tipo de envío y la dirección como queda en la venta confirmada. */
async function deliverTo(
  tx: Tx,
  {
    shippingMethodId,
    deliveryAddressId,
  }: { shippingMethodId: string | null; deliveryAddressId: string | null },
) {
  if (!shippingMethodId) throw new UserError("Elige la distribución: cómo se entrega la venta.");
  const { type, name } = await tx.shippingMethod.findUniqueOrThrow({
    where: { id: shippingMethodId },
  });
  if (!SHIPPING_TYPES[type].logistic) return { type };
  const found =
    deliveryAddressId && (await tx.contactAddress.findUnique({ where: { id: deliveryAddressId } }));
  if (!found) throw new UserError(`Elige la dirección de entrega: ${name} la necesita.`);
  const { label, street, neighborhood, city, state, zip, country } = found;
  const address: Address = { label, street, neighborhood, city, state, zip, country };
  return { type, address };
}

/** Con RFC propio la venta lleva su factura; las demás van en la global. */
export const getsInvoice = (taxId: string | null) => !!taxId && !GENERIC_TAX_IDS.includes(taxId);

export const saveSale = (ctx: Ctx, id: string | null, input: SaleInput) =>
  db.$transaction((tx) => writeSale(tx, ctx, id, input), LONG);

/** `counter` identifica la venta que se captura en una caja. */
export async function writeSale(
  tx: Tx,
  ctx: Ctx,
  id: string | null,
  input: SaleInput,
  counter?: { id: string; shiftId: string | null },
) {
  const { companyId } = ctx;
  const { customerId, warehouseId, salespersonId, attendedById, notes } = input;
  const current = id ? await lockSale(tx, companyId, id) : null;
  if (current && current.status !== "DRAFT")
    throw new UserError("Solo se puede editar un borrador.");
  if (current?.bill && !counter) throw isBill(current.folio);
  const lines = keepSent(current?.lines ?? [], input.lines);

  const customer = await tx.contact.findFirst({
    where: { id: customerId, companyId, active: true, isCustomer: true },
  });
  if (!customer) throw new UserError("El cliente no existe o está archivado.");
  const { shippingMethodId, address } = await delivery(
    tx,
    companyId,
    input,
    current?.shippingMethodId,
  );
  const cfdiUse = getsInvoice(customer.taxId) ? input.cfdiUse : null;
  await assertWarehouse(tx, ctx, warehouseId, current?.warehouseId);
  for (const [field, label] of [
    ["salespersonId", "vendedor"],
    ["attendedById", "usuario que atendió"],
  ] as const) {
    const active = current?.[field] === input[field] ? undefined : true;
    if (!(await tx.membership.count({ where: { id: input[field], companyId, active } })))
      throw new UserError(`El ${label} no existe o ya no tiene acceso.`);
  }
  if (!can(ctx.permissions, "sale.price"))
    checkFreePrices(lines, current?.customerId === customerId ? current.lines : []);

  const { rows, subtotal, total } = await buildLines(tx, companyId, lines);
  const data = {
    customerId,
    customerName: customer.name,
    customerTaxId: customer.taxId,
    warehouseId,
    salespersonId,
    attendedById,
    date: new Date(input.date),
    cfdiUse,
    shippingMethodId,
    deliveryAddressId: address?.id ?? null,
    notes,
    subtotal,
    total,
    ...counter,
  };
  const sale = id
    ? await tx.sale.update({ where: { id, companyId }, data })
    : await tx.sale.create({
        data: {
          ...data,
          companyId,
          folio: await documentFolio(tx, companyId, "sale", "VTA/", warehouseId),
        },
      });
  await writeLines(tx, companyId, sale.id, rows);
  await audit(tx, ctx, id ? "update" : "create", "sale", sale.id, {
    folio: sale.folio,
    customerId,
    warehouseId,
    salespersonId,
    attendedById,
    cfdiUse,
    shippingMethodId,
    deliverTo: address && addressText(address),
    total: total.toFixed(2),
    lines: rows.map((r) => ({
      productId: r.productId,
      quantity: r.quantity.toFixed(),
      price: r.unitPrice.toFixed(),
      source: r.sourceName,
      discount: r.discount.toFixed(),
      lotCode: r.lotCode,
      ...(r.modifiers.length && { modifiers: r.modifiers.map((m) => m.name) }),
      ...(r.note && { note: r.note }),
    })),
  });
  return sale;
}

/** Lo que debe un cliente en ventas confirmadas. */
export const customerBalance = async (companyId: string, customerId: string, client: Tx = db) =>
  (
    await client.sale.aggregate({
      where: { companyId, customerId, status: "CONFIRMED" },
      _sum: { balance: true },
    })
  )._sum.balance ?? new Decimal(0);

export const confirmSale = (ctx: Ctx, id: string, confirmed = false) =>
  db.$transaction((tx) => confirmIn(tx, ctx, id, confirmed), LONG);

/** `atCounter`: se paga completa y se entrega en el momento. */
export async function confirmIn(
  tx: Tx,
  ctx: Ctx,
  id: string,
  confirmed: boolean,
  atCounter = false,
) {
  const { companyId } = ctx;
  const sale = await lockSale(tx, companyId, id);
  if (sale.status !== "DRAFT") throw new UserError("Esta venta ya no es un borrador.");
  if (sale.bill && !atCounter) throw isBill(sale.folio);
  await assertBranch(tx, ctx, sale.warehouseId);
  // Bloquea al cliente: dos ventas simultáneas no deben pasar juntas el límite de crédito.
  if (!atCounter)
    await tx.$queryRaw`SELECT 1 FROM "Contact" WHERE "id" = ${sale.customerId} FOR NO KEY UPDATE`;
  const customer = await tx.contact.findUniqueOrThrow({
    where: { id: sale.customerId },
    include: { paymentTerm: true },
  });
  if (!customer.active || !customer.isCustomer)
    throw new UserError(`${customer.name} está archivado o ya no es cliente.`);
  if (!customer.priceListId)
    throw new UserError(
      `${customer.name} no tiene lista de precios. Asígnale una para confirmar la venta.`,
    );

  const { type: shippingType, address } = await deliverTo(tx, sale);

  const { rows, netPrices, subtotal, total } = await buildLines(
    tx,
    companyId,
    inputLines(sale.lines),
  );
  const goods = rows.filter((r) => r.movesStock);
  const warehouse = await tx.warehouse.findUniqueOrThrow({ where: { id: sale.warehouseId } });
  const pickSteps =
    goods.length && !atCounter
      ? Math.max(warehouse.pickSteps, SHIPPING_TYPES[shippingType].minSteps)
      : 1;
  // En una etapa sale de una vez. Lo demás se aparta.
  const stage = pickSteps === 1 ? "DELIVERED" : "TO_PICK";
  const leaving = goods.map(({ productId, quantity, lotCode }) => ({
    productId,
    quantity,
    lotCode,
  }));
  // Los ingredientes no se apartan: solo salen con lo que se entrega de una vez.
  const recipe =
    stage === "DELIVERED"
      ? await recipesOf(
          companyId,
          rows.map((r) => ({ ...r, modifierIds: modifierIds(r) })),
          tx,
        )
      : null;
  if (recipe) leaving.push(...recipe.goods);
  const stock =
    stage === "DELIVERED" && leaving.length
      ? await postStock(tx, ctx, {
          type: "OUT",
          warehouseId: sale.warehouseId,
          reason: `Venta ${sale.folio}`,
          lines: leaving,
        })
      : null;
  const averages =
    stage === "TO_PICK"
      ? await reserveStock(tx, ctx, sale.warehouseId, leaving)
      : (stock?.costs ?? new Map<string, Decimal>());
  // Un bien entra de regreso a su propio costo: el de sus extras no se le suma.
  const costs = rows.map((r) =>
    r.movesStock ? averages.get(r.productId)! : (recipe?.costs[r.position] ?? new Decimal(0)),
  );

  const warnings: string[] = [];
  /** Con el permiso es un aviso; sin él, la venta espera a quien lo tenga. */
  const authorize = (permission: string, message: string) => {
    if (!can(ctx.permissions, permission)) throw new UserError(`${message} Requiere autorización.`);
    warnings.push(message);
  };
  if (!total.equals(sale.total))
    warnings.push(
      `Los precios o impuestos cambiaron: el total pasa de ${formatMoney(sale.total)} a ${formatMoney(total)}.`,
    );
  const cheap = rows.filter((r) => netPrices[r.position].lessThan(costs[r.position]));
  if (cheap.length)
    authorize(
      "sale.belowCost",
      `Por debajo del costo: ${[...new Set(cheap.map((r) => r.name))].join(", ")}.`,
    );
  const onCredit = !atCounter && customer.creditLimit.greaterThan(0);
  if (onCredit) {
    const owed = (await customerBalance(companyId, customer.id, tx)).plus(total);
    if (owed.greaterThan(customer.creditLimit))
      authorize(
        "sale.credit",
        `${customer.name} debería ${formatMoney(owed)} y su límite de crédito es ${formatMoney(customer.creditLimit)}.`,
      );
  }
  if (warnings.length && !confirmed) throw new ConfirmError(warnings.join(" "));

  const dueDate = new Date(sale.date);
  if (onCredit) dueDate.setUTCDate(dueDate.getUTCDate() + (customer.paymentTerm?.days ?? 0));
  await writeLines(tx, companyId, id, rows, costs);
  const confirmedAt = new Date();
  await tx.sale.update({
    where: { id },
    data: {
      status: "CONFIRMED",
      confirmedAt,
      stage,
      pickSteps,
      ...(stage === "DELIVERED" && { deliveredAt: confirmedAt, deliveredById: ctx.userId }),
      customerName: customer.legalName ?? customer.name,
      customerTaxId: customer.taxId,
      subtotal,
      total,
      balance: total,
      dueDate,
      deliverTo: address,
      stockDocumentId: stock?.id,
      // Una pendiente de la caja que se termina en Ventas ya no es de la caja.
      ...(!atCounter && { shiftId: null }),
    },
  });
  await audit(tx, ctx, "update", "sale", id, {
    folio: sale.folio,
    status: "CONFIRMED",
    stage,
    total: total.toFixed(2),
    ...(warnings.length && { accepted: warnings }),
  });
}

export function cancelSale(ctx: Ctx, id: string, confirmed = false) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const sale = await lockSale(tx, companyId, id);
    if (sale.status === "CANCELLED") throw new UserError("Esta venta ya está cancelada.");
    const isDraft = sale.status === "DRAFT";
    if (isDraft && sale.bill) throw isBill(sale.folio);
    const allowed =
      can(ctx.permissions, isDraft ? "sale.write" : "sale.confirm") ||
      (isDraft && sale.shiftId && can(ctx.permissions, "pos.use"));
    if (!allowed) throw new UserError("No tienes permiso.");
    await assertBranch(tx, ctx, sale.warehouseId);
    if (sale.pickedAt)
      throw new UserError(
        sale.stage === "DELIVERED"
          ? "Esta venta ya se entregó. Registra una devolución."
          : sale.stage === "ON_ROUTE"
            ? "Esta venta va en ruta. Registra primero en su viaje qué pasó con la entrega."
            : "Esta venta ya está surtida. Deshaz primero el surtido.",
      );
    const active = { where: { saleId: id, companyId, cancelledAt: null } };
    const paid = { saleId: id, companyId, payment: { cancelledAt: null } };
    if (await tx.paymentLine.count({ where: paid }))
      throw new UserError("Anula primero sus cobros.");
    if (await tx.saleReturn.count(active)) throw new UserError("Anula primero sus devoluciones.");
    const invoice = await tx.saleInvoice.findFirst({
      where: { companyId, ...LIVE, OR: [{ saleId: id }, { sales: { some: { saleId: id } } }] },
    });
    if (invoice) throw mustCancel(invoice.folio);
    if (!confirmed)
      throw new ConfirmError(
        isDraft
          ? `Se cancelará el borrador ${sale.folio}.`
          : `Se cancelará ${sale.folio} y su mercancía ${sale.stockDocumentId ? "regresará al almacén" : "quedará disponible"}.`,
      );
    if (sale.stockDocumentId) await cancelStock(tx, ctx, sale.stockDocumentId);
    await tx.sale.update({
      where: { id },
      data: { status: "CANCELLED", cancelledAt: new Date(), balance: 0, stage: null },
    });
    await audit(tx, ctx, "update", "sale", id, { folio: sale.folio, status: "CANCELLED" });
  }, LONG);
}

export async function lockConfirmed(tx: Tx, companyId: string, id: string) {
  const sale = await lockSale(tx, companyId, id);
  if (sale.status !== "CONFIRMED") throw new UserError("La venta no está confirmada.");
  return sale;
}

const addToBalance = (tx: Tx, id: string, amount: Decimal) =>
  tx.sale.update({ where: { id }, data: { balance: { increment: amount } } });

/** Comprobantes que el SAT aún da por buenos o de los que falta respuesta. */
export const LIVE = {
  status: { notIn: ["REJECTED", "CANCELLED"] },
} satisfies Prisma.SaleInvoiceWhereInput;
export const mustCancel = (folio: string) => new UserError(`Cancela primero ${folio} ante el SAT.`);

type Paid = { sale: { id: string; folio: string }; amount: Decimal }[];

/**
 * Guarda el cobro y baja el saldo de sus ventas, que ya deben estar bloqueadas.
 * `counter`: lo cobrado en una caja, con el efectivo que entregó el cliente.
 */
export async function savePayment(
  tx: Tx,
  ctx: Ctx,
  { customerId, customerName }: { customerId: string; customerName: string },
  { date, method, reference }: Pick<PaymentInput, "date" | "method" | "reference">,
  lines: Paid,
  counter?: { shiftId: string; received: Decimal | null },
) {
  const { companyId } = ctx;
  const amount = lines.reduce((sum, l) => sum.plus(l.amount), new Decimal(0));
  const payment = await tx.payment.create({
    data: {
      companyId,
      customerId,
      customerName,
      date: new Date(date),
      method,
      reference,
      amount,
      ...(counter ?? { shiftId: method === "CASH" ? await cashShift(tx, ctx, date) : null }),
      folio: await documentFolio(tx, companyId, "payment", "COB/"),
    },
  });
  await tx.paymentLine.createMany({
    data: lines.map(({ sale, amount }) => ({
      paymentId: payment.id,
      companyId,
      saleId: sale.id,
      amount,
    })),
  });
  for (const { sale, amount } of lines) await addToBalance(tx, sale.id, amount.negated());
  await audit(tx, ctx, "create", "payment", payment.id, {
    folio: payment.folio,
    customerId,
    date,
    method,
    reference,
    amount: amount.toFixed(2),
    sales: Object.fromEntries(lines.map((l) => [l.sale.folio, l.amount.toFixed(2)])),
  });
  return payment;
}

/** `refund` registra el reembolso de un saldo a favor. */
export function addPayment(ctx: Ctx, saleId: string, input: PaymentInput, refund: boolean) {
  return db.$transaction(async (tx) => {
    const sale = await lockConfirmed(tx, ctx.companyId, saleId);
    const pending = refund ? sale.balance.negated() : sale.balance;
    if (pending.lessThanOrEqualTo(0))
      throw new UserError(refund ? "La venta no tiene saldo a favor." : "La venta ya está pagada.");
    if (pending.lessThan(input.amount))
      throw new UserError(
        `El importe pasa del saldo ${refund ? "a favor" : "pendiente"}: ${formatMoney(pending)}.`,
      );
    const amount = refund ? new Decimal(input.amount).negated() : new Decimal(input.amount);
    return savePayment(tx, ctx, sale, input, [{ sale, amount }]);
  });
}

/** Siempre en el mismo orden, para que dos cobros simultáneos no se esperen uno al otro. */
const lockSales = (tx: Tx, ids: string[]) =>
  tx.$queryRaw`SELECT 1 FROM "Sale" WHERE "id" = ANY(${ids}) ORDER BY "id" FOR UPDATE`;

/** Un cobro para varias ventas del cliente. */
export function collectPayment(ctx: Ctx, customerId: string, input: CollectInput) {
  const { companyId } = ctx;
  const wanted = Object.entries(input.amounts).filter(([, a]) => Number(a) > 0);
  return db.$transaction(async (tx) => {
    const ids = wanted.map(([id]) => id);
    await lockSales(tx, ids);
    const sales = await tx.sale.findMany({
      where: { id: { in: ids }, companyId, customerId, status: "CONFIRMED" },
    });
    const lines = wanted.map(([id, text]) => {
      const sale = sales.find((s) => s.id === id);
      if (!sale) throw new UserError("Una venta no es de este cliente o no está confirmada.");
      if (sale.balance.lessThan(text))
        throw new UserError(
          `${sale.folio}: el importe pasa del saldo pendiente, ${formatMoney(Decimal.max(sale.balance, 0))}.`,
        );
      return { sale, amount: new Decimal(text) };
    });
    const total = lines.reduce((sum, l) => sum.plus(l.amount), new Decimal(0));
    if (!total.equals(input.amount))
      throw new UserError(
        `Repartiste ${formatMoney(total)} y el cobro es de ${formatMoney(input.amount)}.`,
      );
    return savePayment(tx, ctx, lines[0].sale, input, lines);
  });
}

export function cancelPayment(ctx: Ctx, id: string, confirmed = false) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const found = await tx.payment.findFirst({
      where: { id, companyId },
      include: { lines: true },
    });
    if (!found) throw new UserError("El cobro no existe.");
    await lockSales(
      tx,
      found.lines.map((l) => l.saleId),
    );
    // Se vuelve a leer con las ventas bloqueadas, por si otro lo anuló mientras tanto.
    const { folio, amount, cancelledAt, shiftId } = await tx.payment.findUniqueOrThrow({
      where: { id },
    });
    if (cancelledAt) throw new UserError("Ya está anulado.");
    if (shiftId && !can(ctx.permissions, "pos.supervise"))
      throw new UserError("Está en un turno de caja: pide a quien supervisa que lo anule.");
    // Si el turno se está cerrando, espera a saber si el corte lo contó.
    if (shiftId) await tx.$queryRaw`SELECT 1 FROM "Shift" WHERE "id" = ${shiftId} FOR SHARE`;
    const shift = shiftId && (await tx.shift.findUniqueOrThrow({ where: { id: shiftId } }));
    const invoice = await tx.saleInvoice.findFirst({
      where: { companyId, paymentId: id, ...LIVE },
    });
    if (invoice) throw mustCancel(invoice.folio);
    const { length } = found.lines;
    if (!confirmed)
      throw new ConfirmError(
        `Se anulará ${folio} por ${formatMoney(amount.abs())}${length > 1 ? `, que cubre ${length} ventas` : ""}.${shift && shift.closedAt ? ` El corte de ${shift.folio} ya se hizo y no cambia.` : ""}`,
      );
    await tx.payment.update({ where: { id }, data: { cancelledAt: new Date() } });
    for (const l of found.lines) await addToBalance(tx, l.saleId, l.amount);
    await audit(tx, ctx, "update", "payment", id, { folio, status: "CANCELLED" });
  });
}

export const addReturn = (ctx: Ctx, saleId: string, input: ReturnValues) =>
  db.$transaction((tx) => returnIn(tx, ctx, saleId, input), LONG);

export async function returnIn(tx: Tx, ctx: Ctx, saleId: string, input: ReturnValues) {
  const { companyId } = ctx;
  const { warehouseId, reason, quantities } = input;
  const sale = await lockConfirmed(tx, companyId, saleId);
  await assertWarehouse(tx, ctx, warehouseId, sale.warehouseId);
  const previous = await tx.saleReturnLine.findMany({
    where: { companyId, return: { saleId, cancelledAt: null } },
  });
  const wanted = Object.entries(quantities).filter(([, q]) => Number(q) > 0);
  if (!wanted.length) throw new UserError("Escribe la cantidad de al menos un producto.");
  const products = await tx.product.findMany({
    where: { companyId, id: { in: sale.lines.map((l) => l.productId) } },
    include: { unit: true },
  });

  const lines = wanted.map(([lineId, text]) => {
    const line = sale.lines.find((l) => l.id === lineId);
    if (!line) throw new UserError("Un producto no pertenece a la venta.");
    const quantity = new Decimal(text);
    const { unit } = products.find((p) => p.id === line.productId)!;
    if (!unit.allowsDecimals && !quantity.isInteger())
      throw new UserError(`${line.name}: ${unit.name} solo permite cantidades enteras.`);
    const before = previous.filter((r) => r.saleLineId === lineId);
    const returned = before.reduce((sum, r) => sum.plus(r.quantity), new Decimal(0));
    const left = line.quantity.minus(returned);
    if (quantity.greaterThan(left))
      throw new UserError(`${line.name}: solo quedan ${left.toFixed()} por devolver.`);
    // Por acumulado, para que devolver todo en partes sume exactamente el total de la línea.
    const total = line.total
      .times(returned.plus(quantity))
      .div(line.quantity)
      .toDecimalPlaces(2)
      .minus(before.reduce((sum, r) => sum.plus(r.total), new Decimal(0)));
    return { line, quantity, total };
  });

  const goods = lines.filter((l) => l.line.movesStock);
  const folio = await documentFolio(tx, companyId, "saleReturn", "DEV/", warehouseId);
  // Sin surtir no ha salido nada: solo deja de estar apartado.
  const stock =
    goods.length && sale.stage !== "TO_PICK"
      ? await postStock(tx, ctx, {
          type: "IN",
          warehouseId,
          reason: `Devolución ${folio} de ${sale.folio}`,
          lines: goods.map(({ line, quantity }) => ({
            productId: line.productId,
            quantity,
            lotCode: line.lotCode,
            unitCost: line.unitCost,
            locationId: input.locationId || null,
          })),
        })
      : null;
  const total = lines.reduce((sum, l) => sum.plus(l.total), new Decimal(0));
  const saved = await tx.saleReturn.create({
    data: { companyId, saleId, folio, reason, total, stockDocumentId: stock?.id },
  });
  await tx.saleReturnLine.createMany({
    data: lines.map(({ line, quantity, total }) => ({
      returnId: saved.id,
      companyId,
      saleLineId: line.id,
      quantity,
      total,
    })),
  });
  await addToBalance(tx, saleId, total.negated());
  await audit(tx, ctx, "create", "saleReturn", saved.id, {
    folio,
    sale: sale.folio,
    reason,
    warehouseId,
    total: total.toFixed(2),
    quantities: Object.fromEntries(wanted),
  });
  return saved;
}

export function cancelReturn(ctx: Ctx, id: string, confirmed = false) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const found = await tx.saleReturn.findFirst({ where: { id, companyId } });
    if (!found) throw new UserError("La devolución no existe.");
    const sale = await lockConfirmed(tx, companyId, found.saleId);
    await assertBranch(tx, ctx, sale.warehouseId);
    const { folio, total, cancelledAt, stockDocumentId } = await tx.saleReturn.findUniqueOrThrow({
      where: { id },
    });
    if (cancelledAt) throw new UserError("Ya está anulada.");
    // Su nota de crédito, o la global donde ya se descontó.
    const invoice = await tx.saleInvoice.findFirst({
      where: {
        companyId,
        ...LIVE,
        OR: [{ returnId: id }, { sales: { some: { returnIds: { has: id } } } }],
      },
    });
    if (invoice) throw mustCancel(invoice.folio);
    // Se devolvió antes de surtir: su mercancía nunca salió.
    const unpicked = stockDocumentId
      ? []
      : (
          await tx.saleReturnLine.findMany({
            where: { returnId: id, companyId, saleLine: { movesStock: true } },
            include: { saleLine: true },
          })
        ).map(({ saleLine: { productId, lotCode }, quantity }) => ({
          productId,
          quantity,
          lotCode,
        }));
    if (unpicked.length && sale.stage !== "TO_PICK")
      throw new UserError(
        "Se devolvió antes de surtir y el pedido salió sin esa mercancía. Deshaz primero el surtido.",
      );
    if (!confirmed)
      throw new ConfirmError(
        `Se anulará ${folio}${stockDocumentId ? " y su mercancía volverá a salir del almacén" : unpicked.length ? " y su mercancía volverá a apartarse" : ""}.`,
      );
    if (stockDocumentId) await cancelStock(tx, ctx, stockDocumentId);
    if (unpicked.length) await reserveStock(tx, ctx, sale.warehouseId, unpicked);
    await tx.saleReturn.update({ where: { id }, data: { cancelledAt: new Date() } });
    await addToBalance(tx, found.saleId, total);
    await audit(tx, ctx, "update", "saleReturn", id, { folio, status: "CANCELLED" });
  }, LONG);
}
