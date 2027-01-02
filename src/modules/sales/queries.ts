import "server-only";
import { sumLines } from "@/core/amounts";
import { listedBranch, openedBranch } from "@/core/branch";
import type { Ctx } from "@/core/context";
import { addMonths, dateLabel, dateText, formatDateTime, showDate, today } from "@/core/dates";
import { db } from "@/core/db";
import { Prisma } from "@/generated/prisma/client";
import {
  contains,
  inDates,
  likePattern,
  matching,
  pageArgs,
  searches,
  sortBy,
  type ListParams,
} from "@/core/list";
import { decimalText, Decimal, formatMoney } from "@/core/money";
import { can } from "@/core/permissions";
import { CFDI_USES } from "@/core/sat";
import { addressText, SHIPPING_TYPES, STAGES, type Address } from "@/core/shipping";
import { GENERIC_TAX_IDS } from "@/modules/contacts";
import { availableStock } from "@/modules/inventory";
import { modifierGroups } from "@/modules/products";
import { priceOptions } from "@/modules/price-lists";
import { PAYMENT_METHODS } from "@/core/payment-methods";
import { type SaleValues } from "./schemas";
import { basePrice, customerBalance, deliverable, getsInvoice, LIVE, modifierIds } from "./service";

/** El público va en la factura global; los extranjeros todavía no se facturan. */
const [PUBLIC, FOREIGN] = GENERIC_TAX_IDS;

export const billing = {
  customer: { select: { taxId: true } },
  invoices: { where: { kind: "SALE" }, orderBy: { createdAt: "asc" } },
  globals: { where: { invoice: LIVE }, include: { invoice: true } },
} satisfies Prisma.SaleInclude;

/** En qué va la factura de una venta. */
export function invoiceState(
  sale: Prisma.SaleGetPayload<{ include: typeof billing }>,
  fullyReturned: boolean,
) {
  if (sale.status !== "CONFIRMED") return null;
  const last = sale.invoices.at(-1);
  const found =
    sale.invoices.find((i) => i.status === "STAMPED") ??
    sale.invoices.find((i) => i.status === "CANCELLING" || i.status === "PENDING") ??
    sale.globals[0]?.invoice;
  if (found) {
    const { folio, status } = found;
    if (status === "PENDING") return { label: `${folio}: sin respuesta`, alert: true };
    return {
      label: status === "CANCELLING" ? `${folio}: cancelación en proceso` : folio,
      alert: false,
    };
  }
  if (fullyReturned) return null;
  const { taxId } = sale.customer;
  if (!taxId || taxId === PUBLIC) return { label: "Va en la global", alert: false };
  if (taxId === FOREIGN) return null;
  return { label: last?.status === "REJECTED" ? "Rechazada" : "Por facturar", alert: true };
}

/** Ventas devueltas por completo: ya no hay qué facturar. */
export async function fullyReturned(companyId: string) {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT s."id" FROM "Sale" s
    JOIN "SaleReturn" r ON r."saleId" = s."id" AND r."cancelledAt" IS NULL
    WHERE s."companyId" = ${companyId}
    GROUP BY s."id" HAVING SUM(r."total") >= s."total"`;
  return rows.map((r) => r.id);
}

const paymentType = (amount: Decimal) => (amount.isNegative() ? "Reembolso" : "Cobro");
const person = { include: { user: { select: { name: true } } } };

/** De crédito es la que vence después de su fecha; un borrador todavía no es ninguna. */
const onTerms = (filters: ListParams["filters"]): Prisma.SaleWhereInput =>
  ({
    contado: { dueDate: { lte: db.sale.fields.date } },
    credito: { dueDate: { gt: db.sale.fields.date } },
  })[filters.condicion] ?? {};

/** `open` deja lo que deben o está a favor en toda la empresa, primero lo que vence antes. */
export async function listSales(ctx: Ctx, params: ListParams, open = false) {
  const { companyId } = ctx;
  const { filters } = params;
  const returned = await fullyReturned(companyId);
  const pending = { status: "CONFIRMED" as const, balance: { gt: 0 } };
  const status = {
    borrador: { status: "DRAFT" as const },
    confirmada: { status: "CONFIRMED" as const },
    cancelada: { status: "CANCELLED" as const },
    "por-cobrar": pending,
    vencida: { ...pending, dueDate: { lt: new Date(today()) } },
    "por-facturar": {
      status: "CONFIRMED" as const,
      id: { notIn: returned },
      customer: { taxId: { not: null, notIn: GENERIC_TAX_IDS } },
      invoices: { none: { kind: "SALE" as const, ...LIVE } },
      globals: { none: { invoice: LIVE } },
    },
    "a-favor": { status: "CONFIRMED" as const, balance: { lt: 0 } },
  }[filters.estado];
  const where = {
    companyId,
    ...(open
      ? { status: "CONFIRMED" as const, balance: { not: 0 } }
      : { warehouse: listedBranch(ctx, filters.sucursal) }),
    ...status,
    AND: onTerms(filters),
    date: inDates(params),
    ...(filters.cliente && { customerId: filters.cliente }),
    ...(filters.producto && {
      lines: { some: { productId: filters.producto } },
    }),
    ...matching(params, (q) => [
      { folio: contains(q) },
      { customerName: contains(q) },
      { customer: { name: contains(q) } },
      { salesperson: { user: { name: contains(q) } } },
      { attendedBy: { user: { name: contains(q) } } },
    ]),
  };
  const [rows, total] = await Promise.all([
    db.sale.findMany({
      where,
      include: {
        salesperson: person,
        attendedBy: person,
        shippingMethod: { select: { name: true } },
        ...billing,
      },
      orderBy: sortBy<Prisma.SaleOrderByWithRelationInput>(
        params,
        {
          folio: (folio) => ({ folio }),
          fecha: (date) => ({ date }),
          vence: (sort) => ({ dueDate: { sort, nulls: "last" } }),
          cliente: (customerName) => ({ customerName }),
          vendedor: (name) => ({ salesperson: { user: { name } } }),
          atendio: (name) => ({ attendedBy: { user: { name } } }),
          distribucion: (name) => ({ shippingMethod: { name } }),
          total: (total) => ({ total }),
          saldo: (balance) => ({ balance }),
        },
        [open ? { dueDate: "asc" } : { date: "desc" }, { createdAt: "desc" }, { id: "asc" }],
      ),
      ...pageArgs(params),
    }),
    db.sale.count({ where }),
  ]);
  return {
    rows: rows.map((s) => ({
      id: s.id,
      folio: s.folio,
      date: dateLabel(s.date),
      dueDate: dateLabel(s.dueDate),
      customer: s.customerName,
      salesperson: s.salesperson.user.name,
      attendedBy: s.attendedBy.user.name,
      shipping: s.shippingMethod?.name,
      status: s.status,
      invoice: invoiceState(s, returned.includes(s.id)),
      total: formatMoney(s.total),
      balance: s.status === "CONFIRMED" ? formatMoney(s.balance) : undefined,
      overdue: s.balance.greaterThan(0) && dateText(s.dueDate) < today(),
    })),
    total,
  };
}

/** Lo que debe cada cliente según los días que lleva vencido, primero el que más debe. */
export async function listReceivables({ companyId }: Ctx, params: ListParams) {
  const { estado, condicion } = params.filters;
  const late = Prisma.sql`COALESCE(${today()}::date - s."dueDate", 0)`;
  const sum = (where: Prisma.Sql) =>
    Prisma.sql`COALESCE(SUM(s."balance") FILTER (WHERE ${where}), 0)`;
  const owed = (from: number, to: number) =>
    sum(Prisma.sql`s."balance" > 0 AND ${late} BETWEEN ${from}::int AND ${to}::int`);
  const names = searches(params).map((q) => Prisma.sql`c."name" ILIKE ${likePattern(q)}`);
  const grouped = Prisma.sql`
    SELECT c."id", c."name", SUM(s."balance") AS balance,
      ${owed(-1e6, 0)} AS current, ${owed(1, 30)} AS d30, ${owed(31, 60)} AS d60,
      ${owed(61, 90)} AS d90, ${owed(91, 1e6)} AS older, ${sum(Prisma.sql`s."balance" < 0`)} AS credit
    FROM "Sale" s JOIN "Contact" c ON c."id" = s."customerId"
    WHERE s."companyId" = ${companyId} AND s."status" = 'CONFIRMED' AND s."balance" <> 0
      ${names.length ? Prisma.sql`AND (${Prisma.join(names, " OR ")})` : Prisma.empty}
      ${
        condicion === "contado"
          ? Prisma.sql`AND s."dueDate" <= s."date"`
          : condicion === "credito"
            ? Prisma.sql`AND s."dueDate" > s."date"`
            : Prisma.empty
      }
    GROUP BY c."id", c."name"
    ${
      estado === "vencida"
        ? Prisma.sql`HAVING ${owed(1, 1e6)} > 0`
        : estado === "a-favor"
          ? Prisma.sql`HAVING ${sum(Prisma.sql`s."balance" < 0`)} < 0`
          : Prisma.empty
    }`;
  const column = (name: string) => (dir: string) => Prisma.raw(`${name} ${dir}`);
  const order = sortBy(
    params,
    {
      cliente: column('"name"'),
      "por-vencer": column("current"),
      30: column("d30"),
      60: column("d60"),
      90: column("d90"),
      mas: column("older"),
      // Lo que está a favor es negativo.
      "a-favor": (dir) => Prisma.raw(`credit ${dir === "asc" ? "desc" : "asc"}`),
      saldo: column("balance"),
    },
    [Prisma.raw('balance DESC, "name", "id"')],
  );
  type Amount = "current" | "d30" | "d60" | "d90" | "older" | "credit" | "balance";
  const { skip, take } = pageArgs(params);
  const [rows, [{ total }]] = await Promise.all([
    db.$queryRaw<({ id: string; name: string } & Record<Amount, Decimal>)[]>`
      SELECT * FROM (${grouped}) g ORDER BY ${Prisma.join(order)} LIMIT ${take} OFFSET ${skip}`,
    db.$queryRaw<{ total: number }[]>`SELECT COUNT(*)::int AS total FROM (${grouped}) g`,
  ]);
  const amount = (value: Decimal) => (value.isZero() ? "" : formatMoney(value));
  return {
    rows: rows.map((r) => ({
      id: r.id,
      name: r.name,
      current: amount(r.current),
      d30: amount(r.d30),
      d60: amount(r.d60),
      d90: amount(r.d90),
      older: amount(r.older),
      credit: amount(r.credit.negated()),
      balance: formatMoney(r.balance),
    })),
    total,
  };
}

/** Totales de lo que deben los clientes, o uno, lo vencido y lo que tienen a favor. */
export async function receivableSummary(
  { companyId }: Ctx,
  filters: ListParams["filters"],
  customerId?: string,
) {
  const sum = async (where: Prisma.SaleWhereInput) =>
    (
      await db.sale.aggregate({
        where: { companyId, customerId, status: "CONFIRMED", AND: onTerms(filters), ...where },
        _sum: { balance: true },
      })
    )._sum.balance ?? new Decimal(0);
  const [owed, overdue, credit] = await Promise.all([
    sum({ balance: { gt: 0 } }),
    sum({ balance: { gt: 0 }, dueDate: { lt: new Date(today()) } }),
    sum({ balance: { lt: 0 } }),
  ]);
  return {
    owed: formatMoney(owed),
    overdue: overdue.isZero() ? "" : formatMoney(overdue),
    credit: credit.isZero() ? "" : formatMoney(credit.negated()),
  };
}

/** Clientes que deben algo, primero el que más. */
export async function pendingCustomers({ companyId }: Ctx) {
  const owed = await db.sale.groupBy({
    by: ["customerId"],
    where: { companyId, status: "CONFIRMED", balance: { gt: 0 } },
    _sum: { balance: true },
    _count: true,
    orderBy: { _sum: { balance: "desc" } },
  });
  const customers = await db.contact.findMany({
    where: { companyId, id: { in: owed.map((o) => o.customerId) } },
    select: { id: true, name: true },
  });
  return owed.map((o) => ({
    id: o.customerId,
    name: customers.find((c) => c.id === o.customerId)!.name,
    sales: o._count,
    balance: formatMoney(o._sum.balance ?? new Decimal(0)),
  }));
}

const MAX_COLLECTED = 200;

/** Un cliente y las ventas que debe, primero la que vence antes. */
export async function customerDebt({ companyId }: Ctx, id: string) {
  const customer = await db.contact.findFirst({
    where: { id, companyId },
    select: { id: true, name: true },
  });
  if (!customer) return null;
  const sales = await db.sale.findMany({
    where: { companyId, customerId: id, status: "CONFIRMED", balance: { gt: 0 } },
    orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
    take: MAX_COLLECTED + 1,
  });
  return {
    ...customer,
    more: sales.length > MAX_COLLECTED,
    sales: sales.slice(0, MAX_COLLECTED).map((s) => ({
      id: s.id,
      folio: s.folio,
      dueDate: dateLabel(s.dueDate),
      balance: s.balance.toFixed(2),
      balanceLabel: formatMoney(s.balance),
    })),
  };
}

/** `missing` son los cobros a los que les falta un complemento. */
export async function listCollections(
  { companyId }: Ctx,
  params: ListParams,
  missing: Set<string>,
) {
  const { filters } = params;
  const where = {
    companyId,
    ...(filters.estado === "anulados" ? { NOT: { cancelledAt: null } } : { cancelledAt: null }),
    ...(filters.estado === "sin-complemento" && { id: { in: [...missing] } }),
    date: inDates(params),
    ...matching(params, (q) => [
      { folio: contains(q) },
      { customerName: contains(q) },
      { customer: { name: contains(q) } },
      { reference: contains(q) },
      { lines: { some: { sale: { folio: contains(q) } } } },
    ]),
  };
  const [rows, total] = await Promise.all([
    db.payment.findMany({
      where,
      include: {
        lines: { include: { sale: { select: { folio: true } } } },
        invoices: { where: { status: { in: ["PENDING", "STAMPED", "CANCELLING"] } } },
      },
      orderBy: sortBy<Prisma.PaymentOrderByWithRelationInput>(
        params,
        {
          folio: (folio) => ({ folio }),
          fecha: (date) => ({ date }),
          cliente: (customerName) => ({ customerName }),
          importe: (amount) => ({ amount }),
        },
        [{ date: "desc" }, { createdAt: "desc" }, { id: "asc" }],
      ),
      ...pageArgs(params),
    }),
    db.payment.count({ where }),
  ]);
  return {
    rows: rows.map((p) => ({
      id: p.id,
      folio: p.folio,
      date: dateLabel(p.date),
      customer: p.customerName,
      sales: p.lines.length > 1 ? `${p.lines.length} ventas` : p.lines[0].sale.folio,
      method: PAYMENT_METHODS[p.method],
      reference: p.reference,
      amount: formatMoney(p.amount),
      complements: p.invoices.map((i) => i.folio).join(", "),
      deadline: missing.has(p.id) ? complementDeadline(p.date) : null,
    })),
    total,
  };
}

/** El SAT pide el complemento a más tardar el día 5 del mes siguiente al cobro. */
function complementDeadline(paid: Date) {
  const day = `${addMonths(`${dateText(paid).slice(0, 7)}-01`, 1).slice(0, 8)}05`;
  return { label: showDate(day), late: day < today() };
}

export async function getCollection({ companyId }: Ctx, id: string) {
  const p = await db.payment.findFirst({
    where: { id, companyId },
    include: {
      shift: { select: { folio: true } },
      lines: { include: { sale: true }, orderBy: { sale: { folio: "asc" } } },
    },
  });
  return (
    p && {
      id: p.id,
      folio: p.folio,
      date: dateLabel(p.date),
      customerId: p.customerId,
      customer: p.customerName,
      type: paymentType(p.amount),
      method: PAYMENT_METHODS[p.method],
      reference: p.reference,
      amount: formatMoney(p.amount),
      shift: p.shift?.folio,
      cancelled: !!p.cancelledAt,
      deadline: complementDeadline(p.date),
      lines: p.lines.map((l) => ({
        id: l.saleId,
        folio: l.sale.folio,
        date: dateLabel(l.sale.date),
        total: formatMoney(l.sale.total),
        amount: formatMoney(l.amount),
      })),
    }
  );
}

/** Cuántas ventas tiene un cliente o un producto en la sucursal activa, como su lista. */
export const countSales = (ctx: Ctx, of: { customerId: string } | { productId: string }) =>
  db.sale.count({
    where: {
      companyId: ctx.companyId,
      warehouse: listedBranch(ctx),
      ...("customerId" in of ? of : { lines: { some: { productId: of.productId } } }),
    },
  });

/** Precios, impuestos y existencias de los productos elegidos en una venta. */
/** Modificadores y nota de una línea, como "Aderezo +$15.00". */
export const lineDetail = (l: { modifiers: Prisma.JsonValue; note: string }) => [
  ...(l.modifiers as { name: string; price: string }[]).map((m) =>
    Number(m.price) ? `${m.name} +${formatMoney(m.price)}` : m.name,
  ),
  ...(l.note ? [l.note] : []),
];

export async function saleProducts(ctx: Ctx, ids: string[]) {
  const { companyId } = ctx;
  const products = await db.product.findMany({
    where: { companyId, id: { in: ids } },
    include: { unit: true, taxes: { include: { tax: true } } },
  });
  const [prices, stock, groupsOf] = await Promise.all([
    priceOptions(companyId, products),
    availableStock(ctx, ids),
    modifierGroups(companyId, ids),
  ]);
  return products.map((p) => ({
    id: p.id,
    symbol: p.unit.symbol,
    decimals: p.unit.allowsDecimals,
    /** Se vende por kilo: su cantidad puede salir de la báscula. */
    weighed: p.unit.satCode === "KGM" && p.unit.allowsDecimals,
    movesStock: p.type === "GOOD",
    tracked: p.tracking !== "NONE",
    prices: prices.get(p.id)!,
    taxes: p.taxes.map(({ tax }) => ({
      name: tax.name,
      rate: tax.rate.toFixed(),
      kind: tax.kind,
    })),
    groups: groupsOf(p.id),
    stock: stock.filter((s) => s.productId === p.id),
  }));
}

export type SaleProduct = Awaited<ReturnType<typeof saleProducts>>[number];

/** Lo que el vendedor necesita saber del cliente elegido. */
/** Formas de envío activas, más la que ya tenga la venta. */
export const shippingOptions = async ({ companyId }: Ctx, current = "") =>
  (
    await db.shippingMethod.findMany({
      where: { companyId, OR: [{ active: true }, { id: current }] },
      orderBy: { name: "asc" },
    })
  ).map((m) => ({ value: m.id, label: m.name, logistic: SHIPPING_TYPES[m.type].logistic }));
export type ShippingOption = Awaited<ReturnType<typeof shippingOptions>>[number];

export async function saleCustomer({ companyId }: Ctx, id: string) {
  const c = await db.contact.findFirst({
    where: { id, companyId, isCustomer: true },
    include: {
      priceList: true,
      paymentTerm: true,
      salesperson: true,
      addresses: { where: deliverable, orderBy: { position: "asc" } },
    },
  });
  if (!c) return null;
  return {
    id: c.id,
    name: c.name,
    phone: c.phone ?? "",
    isGeneric: c.isGeneric,
    /** Sus domicilios como van en una cuenta a domicilio, el más nuevo al final. */
    places: c.addresses.map((a) =>
      [a.street, a.neighborhood, a.city, a.reference].filter(Boolean).join(", "),
    ),
    priceListId: c.priceListId,
    priceListName: c.priceList?.name,
    getsInvoice: getsInvoice(c.taxId),
    cfdiUse: c.cfdiUse ?? "",
    addresses: c.addresses.map((a) => ({ value: a.id, label: addressText(a) })),
    /** Solo se propone si es la única; entre varias, la elige el vendedor. */
    addressId: c.addresses.length === 1 ? c.addresses[0].id : "",
    salespersonId: c.salesperson?.active ? c.salesperson.id : null,
    credit: c.creditLimit.greaterThan(0)
      ? [formatMoney(c.creditLimit), c.paymentTerm?.name].filter(Boolean).join(", ")
      : null,
    owed: formatMoney(await customerBalance(companyId, id)),
  };
}

export type SaleCustomer = NonNullable<Awaited<ReturnType<typeof saleCustomer>>>;

/** Venta con la forma que espera el formulario. */
export async function getSaleValues({ companyId }: Ctx, id: string): Promise<SaleValues | null> {
  const s = await db.sale.findFirst({
    where: { id, companyId },
    include: {
      lines: { orderBy: { position: "asc" }, include: { sent: true } },
      customer: true,
    },
  });
  return (
    s && {
      customerId: s.customerId,
      customerLabel: s.customer.name,
      warehouseId: s.warehouseId,
      salespersonId: s.salespersonId,
      attendedById: s.attendedById,
      date: dateText(s.date),
      cfdiUse: s.cfdiUse ?? "",
      shippingMethodId: s.shippingMethodId ?? "",
      deliveryAddressId: s.deliveryAddressId ?? "",
      notes: s.notes,
      lines: s.lines.map((l) => ({
        productId: l.productId,
        productLabel: `${l.name} · ${l.sku}`,
        quantity: l.quantity.toFixed(),
        source: l.source === "MANUAL" ? "manual" : (l.priceListId ?? "base"),
        unitPrice: l.source === "MANUAL" ? decimalText(basePrice(l)) : "",
        discount: l.discount.isZero() ? "" : l.discount.toFixed(),
        lotCode: l.lotCode ?? "",
        modifiers: modifierIds(l),
        note: l.note,
        ...(l.sent && {
          sent: {
            id: l.sent.id,
            modifiers: l.modifiers as { id: string; name: string; price: string }[],
            ready: !!l.sent.readyAt,
          },
        }),
      })),
    }
  );
}

/** Venta para consultar o imprimir, con los importes guardados. */
export async function getSale(ctx: Ctx, id: string) {
  const { companyId } = ctx;
  const s = await db.sale.findFirst({
    where: {
      id,
      companyId,
      // Facturación es de toda la empresa.
      warehouse: openedBranch(ctx, "saleInvoice.read"),
    },
    include: {
      company: true,
      warehouse: { include: { branch: true } },
      salesperson: person,
      attendedBy: person,
      lines: {
        orderBy: { position: "asc" },
        include: {
          product: { include: { unit: true } },
          returns: { where: { return: { cancelledAt: null } } },
        },
      },
      payments: { include: { payment: true }, orderBy: { payment: { createdAt: "asc" } } },
      returns: { orderBy: { createdAt: "asc" } },
      ...billing,
      shippingMethod: true,
      deliveryAddress: true,
      bill: true,
    },
  });
  if (!s) return null;
  const zero = new Decimal(0);
  const { taxes } = sumLines(
    s.lines.map((l) => ({
      ...l,
      taxes: l.taxes as { name: string; amount: string }[],
    })),
  );
  // El margen no cuenta lo devuelto.
  let sold = zero;
  let cost = zero;
  for (const l of s.lines) {
    const left = l.returns.reduce((sum, r) => sum.minus(r.quantity), l.quantity);
    sold = sold.plus(l.subtotal.times(left).div(l.quantity));
    cost = cost.plus(l.unitCost.times(left));
  }
  const margin = sold.minus(cost);
  const destination = (s.deliverTo as Address | null) ?? s.deliveryAddress;
  return {
    /** Cuenta de restaurante sin cobrar. */
    openBill: !!s.bill && s.status === "DRAFT",
    id: s.id,
    folio: s.folio,
    status: s.status,
    company: { name: s.company.name, taxId: s.company.taxId },
    customerId: s.customerId,
    customer: s.customerName,
    customerTaxId: s.customerTaxId,
    salesperson: s.salesperson.user.name,
    attendedBy: s.attendedBy.user.name,
    warehouseId: s.warehouseId,
    warehouse: s.warehouse.name,
    branch: s.warehouse.branch,
    date: dateLabel(s.date),
    dueDate: dateLabel(s.dueDate),
    overdue: s.balance.greaterThan(0) && dateText(s.dueDate) < today(),
    notes: s.notes,
    shipping: s.shippingMethod?.name,
    /** Confirmada, la copia; en borrador, la dirección actual. */
    deliverTo: destination && addressText(destination),
    stage: s.stage && STAGES[s.stage],
    /** Su mercancía sigue apartada en el almacén. */
    reserved: s.stage === "TO_PICK",
    cfdiUse: s.cfdiUse && `${s.cfdiUse} · ${CFDI_USES[s.cfdiUse]}`,
    invoice: invoiceState(
      s,
      s.lines.every((l) => l.returns.reduce((n, r) => n.minus(r.quantity), l.quantity).isZero()),
    ),
    lines: s.lines.map((l) => {
      const returned = l.returns.reduce((sum, r) => sum.plus(r.quantity), zero);
      return {
        id: l.id,
        name: l.name,
        detail: lineDetail(l).join(", "),
        sku: l.sku,
        lotCode: l.lotCode,
        quantity: `${l.quantity.toFixed()} ${l.symbol}`,
        source: l.sourceName,
        unitPrice: formatMoney(l.unitPrice),
        discount: l.discount.isZero() ? "" : `${l.discount.toFixed()} %`,
        subtotal: formatMoney(l.subtotal),
        returned: returned.isZero() ? "" : returned.toFixed(),
        /** Lo que aún se puede devolver. */
        left: l.quantity.minus(returned).toFixed(),
        decimals: l.product.unit.allowsDecimals,
      };
    }),
    subtotal: formatMoney(s.subtotal),
    taxes: taxes.map(({ name, amount }) => ({
      name,
      amount: formatMoney(amount),
    })),
    total: formatMoney(s.total),
    /** Positivo se debe, negativo es saldo a favor. */
    balanceSign: s.balance.isZero() ? 0 : s.balance.isPositive() ? 1 : -1,
    balance: formatMoney(s.balance.abs()),
    balanceText: decimalText(s.balance.abs()),
    margin:
      s.status === "CONFIRMED" && can(ctx.permissions, "sale.margin")
        ? {
            cost: formatMoney(cost.toDecimalPlaces(2)),
            amount: formatMoney(margin.toDecimalPlaces(2)),
            percent: sold.isZero() ? "" : `${margin.div(sold).times(100).toFixed(1)} %`,
          }
        : null,
    payments: s.payments.map(({ payment: p, amount }) => ({
      id: p.id,
      folio: p.folio,
      date: dateLabel(p.date),
      type: paymentType(p.amount),
      method: PAYMENT_METHODS[p.method],
      reference: p.reference,
      amount: formatMoney(amount),
      cancelled: !!p.cancelledAt,
    })),
    returns: s.returns.map((r) => ({
      id: r.id,
      folio: r.folio,
      date: formatDateTime(r.createdAt),
      reason: r.reason,
      total: formatMoney(r.total),
      cancelled: !!r.cancelledAt,
    })),
  };
}

export type SaleDetail = NonNullable<Awaited<ReturnType<typeof getSale>>>;
