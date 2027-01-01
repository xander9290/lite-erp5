import "server-only";
import { randomUUID } from "node:crypto";
import { audit } from "@/core/audit";
import type { Ctx } from "@/core/context";
import { openedBranch, seesBranch } from "@/core/branch";
import { db, type Tx } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import { Decimal } from "@/core/money";
import { documentFolio } from "@/core/sequence";
import { today } from "@/core/dates";
import type {
  Prisma,
  SaleInvoice,
  SaleInvoiceKind,
  SaleInvoiceStatus,
} from "@/generated/prisma/client";
import type { Cfdi } from "./cfdi";
import { can, type Permission } from "@/core/permissions";
import {
  draft,
  draftGlobal,
  globalPeriod,
  globalSales,
  globalTotal,
  isLive,
  local,
  sameTarget,
  type Draft,
  type Target,
} from "./drafts";
import type { CancelInput, GlobalInput, StampInput } from "./schemas";
import { buildWaybillCfdi, type Transfer } from "./waybill-cfdi";
import { satStatus, swCancel, swEnvironment, swStamp, swToken, type Stamp } from "./sw";

const HOUR = 3_600_000;
/** SW reconoce un envío repetido durante 72 horas; después podría timbrarlo otra vez. */
export const tooOld = (sentAt: Date) => Date.now() - sentAt.getTime() > 70 * HOUR;

const FOLIOS = {
  SALE: ["saleInvoice", "FAC/"],
  PAYMENT: ["paymentInvoice", "CPG/"],
  CREDIT: ["creditInvoice", "NCV/"],
  GLOBAL: ["globalInvoice", "FGL/"],
  WAYBILL: ["waybill", "CPO/"],
} as const;

type Store = {
  kind: SaleInvoiceKind;
  /** Uno rechazado se corrige sobre el mismo, para no gastar folios. */
  rejected?: { id: string; folio: string };
  data: Pick<
    Prisma.SaleInvoiceUncheckedCreateInput,
    "saleId" | "paymentId" | "returnId" | "tripId" | "replacesId" | "dateFrom" | "dateTo"
  >;
  log: object;
  build: (folio: string) => Promise<Draft>;
};

/** Guarda lo que se va a enviar antes de enviarlo. Un envío sin respuesta se repite tal cual. */
async function store(tx: Tx, ctx: Ctx, { kind, rejected, data, log, build }: Store) {
  const { companyId } = ctx;
  const environment = swEnvironment();
  swToken(environment);
  const [key, prefix] = FOLIOS[kind];
  const folio = rejected?.folio ?? (await documentFolio(tx, companyId, key, prefix));
  const { cfdi, missing, total } = await build(folio);
  if (missing.length) throw new UserError(`Falta ${missing.join("; ")}.`);
  const fields = {
    ...data,
    status: "PENDING" as const,
    customerName: cfdi.Receptor.Nombre,
    customerTaxId: cfdi.Receptor.Rfc,
    total,
    environment,
    customId: `erp-${randomUUID()}`,
    sentAt: new Date(),
    payload: JSON.stringify(cfdi),
    message: "",
  };
  const invoice = rejected
    ? await tx.saleInvoice.update({ where: { id: rejected.id }, data: fields })
    : await tx.saleInvoice.create({ data: { ...fields, companyId, kind, folio } });
  await audit(tx, ctx, rejected ? "update" : "create", "saleInvoice", invoice.id, {
    ...log,
    folio,
    total: total.toFixed(2),
  });
  return invoice;
}

const lockSales = (tx: Tx, ids: string[]) =>
  tx.$queryRaw`SELECT 1 FROM "Sale" WHERE "id" = ANY(${ids}) ORDER BY "id" FOR UPDATE`;

/** Las ventas de un cobro. */
const paidSales = async (tx: Tx, paymentId: string) =>
  (await tx.paymentLine.findMany({ where: { paymentId } })).map((l) => l.saleId);

async function prepare(tx: Tx, ctx: Ctx, target: Target, input: StampInput) {
  const { companyId } = ctx;
  const { kind, replacesId } = target;
  const isPayment = kind === "PAYMENT";
  const ids = isPayment ? await paidSales(tx, target.paymentId) : [target.saleId];
  await lockSales(tx, ids);
  const sales = await tx.sale.findMany({
    where: { id: { in: ids }, companyId, status: "CONFIRMED" },
    include: { invoices: true, globals: { include: { invoice: true } } },
  });
  const [sale] = sales;
  if (!sale) throw new UserError("La venta no está confirmada.");
  const issued = isPayment
    ? await tx.saleInvoice.findMany({ where: { companyId, paymentId: target.paymentId } })
    : sale.invoices;
  const same = issued.filter((i) => sameTarget(target, i));
  const live = same.filter(isLive);
  const replaced = live.find((i) => i.id === replacesId);
  if (replacesId && replaced?.status !== "STAMPED")
    throw new UserError("Solo se sustituye un comprobante timbrado y vigente.");
  // Un cobro sí puede tener varios complementos, de facturas distintas: lo revisa `draft`.
  const other = live.find(
    (i) =>
      i.id !== replacesId &&
      (!isPayment || i.status === "PENDING" || (replacesId && i.replacesId === replacesId)),
  );
  if (other)
    throw new UserError(
      other.status === "PENDING"
        ? `${other.folio} se envió y no se sabe si se timbró. Consúltalo antes de hacer otro.`
        : `Ya existe ${other.folio}.`,
    );
  if (kind === "SALE") {
    const inGlobal = sale.globals.find((g) => isLive(g.invoice));
    if (inGlobal)
      throw new UserError(`La venta está en la factura global ${inGlobal.invoice.folio}.`);
    if (replaced) await checkDependents(tx, companyId, ids, replaced.uuid!);
  }
  if ((kind !== "SALE" || !sale.balance.greaterThan(0)) && !input.paymentForm)
    throw new UserError("Elige la forma de pago.");
  return store(tx, ctx, {
    kind,
    rejected: same.find((i) => i.status === "REJECTED" && i.replacesId === replacesId),
    data: {
      saleId: isPayment ? null : sale.id,
      replacesId,
      paymentId: isPayment ? target.paymentId : null,
      returnId: kind === "CREDIT" ? target.returnId : null,
    },
    log: { ...input, sales: sales.map((s) => s.folio), customerId: sale.customerId },
    build: (folio) => draft(tx, companyId, target, { ...input, folio }),
  });
}

/** Los complementos y notas dependen de su factura: van primero. */
async function checkDependents(tx: Tx, companyId: string, saleIds: string[], uuid: string) {
  const ofSales = { saleId: { in: saleIds } };
  const dependent = await tx.saleInvoice.findFirst({
    where: {
      companyId,
      kind: { in: ["PAYMENT", "CREDIT"] },
      status: { notIn: ["REJECTED", "CANCELLED"] },
      // Un cobro puede cubrir la venta sin que su complemento mencione esta factura.
      payload: { contains: uuid },
      OR: [ofSales, { payment: { lines: { some: ofSales } } }],
    },
  });
  if (dependent) throw new UserError(`Cancela primero ${dependent.folio}, que depende de esta.`);
}

async function prepareGlobal(tx: Tx, ctx: Ctx, input: GlobalInput) {
  const { companyId } = ctx;
  const { periodicity, day, paymentForm, expected } = input;
  const period = globalPeriod(periodicity, day);
  if (period.to > today()) throw new UserError("El periodo todavía no termina.");
  await lockSales(
    tx,
    (await globalSales(tx, companyId, period)).map((s) => s.sale.id),
  );
  // Se vuelven a leer ya bloqueadas: otra persona pudo facturar o devolver alguna.
  const sales = await globalSales(tx, companyId, period);
  if (!sales.length) throw new UserError("No hay ventas por facturar en ese periodo.");
  if (expected !== globalTotal(sales).toFixed(2))
    throw new UserError("Las ventas del periodo cambiaron. Recarga la página para revisarlas.");
  const dates = { dateFrom: new Date(period.from), dateTo: new Date(period.to) };
  const rejected = await tx.saleInvoice.findFirst({
    where: { companyId, kind: "GLOBAL", status: "REJECTED", ...dates },
    orderBy: { createdAt: "desc" },
  });
  const invoice = await store(tx, ctx, {
    kind: "GLOBAL",
    rejected: rejected ?? undefined,
    data: dates,
    log: { paymentForm, dateFrom: period.from, dateTo: period.to },
    build: (folio) =>
      draftGlobal(tx, companyId, sales, { folio, paymentForm, periodicity, from: period.from }),
  });
  await tx.globalInvoiceSale.deleteMany({ where: { invoiceId: invoice.id } });
  await tx.globalInvoiceSale.createMany({
    data: sales.map(({ sale, total, returnIds }) => ({
      invoiceId: invoice.id,
      companyId,
      saleId: sale.id,
      total,
      returnIds,
    })),
  });
  return invoice;
}

type Row = SaleInvoice;

/** Cambia la factura solo si sigue como se leyó: otra persona pudo terminar antes. */
const change = (
  ctx: Ctx,
  { id, folio, status, customId }: Row,
  data: Parameters<typeof db.saleInvoice.updateMany>[0]["data"],
  log?: object,
) =>
  db.$transaction(async (tx) => {
    const { count } = await tx.saleInvoice.updateMany({
      where: { id, companyId: ctx.companyId, status, customId },
      data,
    });
    if (count && log) await audit(tx, ctx, "update", "saleInvoice", id, { folio, ...log });
    return count > 0;
  });

/** Envía a SW fuera de cualquier transacción y guarda el resultado. */
async function send(ctx: Ctx, invoice: Row, repeated: boolean) {
  const { id } = invoice;
  const environment = swEnvironment();
  swToken(invoice.environment);
  const outcome = await swStamp(environment, invoice.payload, invoice.customId);
  // Un token rechazado no dice nada de un envío anterior sin respuesta.
  if (outcome.status === "rejected" && outcome.denied && repeated)
    throw new UserError(outcome.message);
  if (outcome.status === "stamped") {
    const { uuid, xml, stamp } = outcome;
    await change(
      ctx,
      invoice,
      { status: "STAMPED", uuid, xml, stamp, stampedAt: new Date(), message: "" },
      { status: "STAMPED", uuid },
    );
  } else if (outcome.status === "rejected") {
    await change(ctx, invoice, { status: "REJECTED", message: outcome.message });
    // Al repetir un envío, el motivo se ve en la propia factura.
    if (!repeated) throw new UserError(`No se timbró. ${outcome.message}`);
  } else await change(ctx, invoice, { message: outcome.message });
  return { id };
}

const LONG = { timeout: 30_000 };

type WaybillOf = { tripId: string; replacesId: string | null };

/** Timbra el traslado de un viaje. `prepare` lo bloquea, lo revisa y dice qué lleva. */
export async function stampWaybill(
  ctx: Ctx,
  { tripId, replacesId }: WaybillOf,
  prepare: (tx: Tx) => Promise<Transfer>,
) {
  const { companyId } = ctx;
  const invoice = await db.$transaction(async (tx) => {
    const transfer = await prepare(tx);
    const issued = await tx.saleInvoice.findMany({ where: { companyId, tripId } });
    const replaced = issued.find((i) => i.id === replacesId);
    if (replacesId && replaced?.status !== "STAMPED")
      throw new UserError("Solo se sustituye un comprobante timbrado y vigente.");
    const other = issued.find((i) => isLive(i) && i.id !== replacesId);
    if (other)
      throw new UserError(
        other.status === "PENDING"
          ? `${other.folio} se envió y no se sabe si se timbró. Consúltalo antes de hacer otro.`
          : other.status === "CANCELLING"
            ? `Espera a que el SAT cancele ${other.folio}.`
            : replacesId
              ? `Cancela primero ${other.folio} ante el SAT.`
              : `Ya existe ${other.folio}: sustitúyelo.`,
      );
    return store(tx, ctx, {
      kind: "WAYBILL",
      rejected: issued.find((i) => i.status === "REJECTED" && i.replacesId === replacesId),
      data: { tripId, replacesId },
      log: { tripId },
      build: async (folio) => ({
        ...buildWaybillCfdi(transfer, {
          folio,
          issuedAt: local(new Date()),
          replacedUuid: replaced?.uuid ?? undefined,
        }),
        total: new Decimal(0),
      }),
    });
  }, LONG);
  return send(ctx, invoice, false);
}

export async function stampSale(ctx: Ctx, target: Target, input: StampInput) {
  return send(ctx, await db.$transaction((tx) => prepare(tx, ctx, target, input), LONG), false);
}

/** Quien usa la caja solo factura las ventas de caja de sus sucursales. */
export async function stampTicket(ctx: Ctx, saleId: string, input: StampInput) {
  const isTicket = await db.sale.count({
    where: {
      id: saleId,
      companyId: ctx.companyId,
      shiftId: { not: null },
      warehouse: openedBranch(ctx),
    },
  });
  if (!isTicket) throw new UserError("Esta venta no se hizo en una caja: búscala en Ventas.");
  return stampSale(ctx, { kind: "SALE", saleId, replacesId: null }, input);
}

export async function stampGlobal(ctx: Ctx, input: GlobalInput) {
  return send(ctx, await db.$transaction((tx) => prepareGlobal(tx, ctx, input), LONG), false);
}

/**
 * Con permiso de facturas de venta o, si es de un viaje, de Carta Porte.
 * "pos.use" solo cuenta para la factura de una venta de caja de sus sucursales.
 */
async function findInvoice(
  ctx: Ctx,
  id: string,
  status: SaleInvoiceStatus,
  ...allowed: Permission[]
) {
  const found = await db.saleInvoice.findFirst({
    where: { id, companyId: ctx.companyId },
    include: { sale: { include: { warehouse: true } } },
  });
  if (!found) throw new UserError("El comprobante no existe.");
  const { sale, ...invoice } = found;
  const isTicket =
    invoice.kind === "SALE" && !!sale?.shiftId && seesBranch(ctx, sale.warehouse.branchId);
  const needed: Permission[] = invoice.kind === "WAYBILL" ? ["waybill.stamp"] : allowed;
  if (!needed.some((p) => can(ctx.permissions, p) && (p !== "pos.use" || isTicket)))
    throw new UserError("No tienes permiso.");
  if (invoice.status !== status)
    throw new UserError("El comprobante ya cambió de estado. Recarga la página.");
  return invoice;
}

/** Repite un envío sin respuesta, para saber si se timbró. */
export async function resendInvoice(ctx: Ctx, id: string) {
  const invoice = await findInvoice(ctx, id, "PENDING", "sale.stamp", "pos.use");
  if (tooOld(invoice.sentAt))
    throw new UserError(
      "Ya pasaron más de 70 horas y repetir el envío podría timbrar dos veces. Búscalo en el portal de SW.",
    );
  return send(ctx, invoice, true);
}

/** Último recurso, cuando ya no es seguro repetir el envío. */
export async function discardInvoice(ctx: Ctx, id: string, confirmed = false) {
  const invoice = await findInvoice(ctx, id, "PENDING", "sale.cancelInvoice");
  if (!tooOld(invoice.sentAt)) throw new UserError("Todavía puedes repetir el envío.");
  if (!confirmed)
    throw new ConfirmError(
      `Busca ${invoice.folio} en el portal de SW. Si aparece timbrado, cancélalo ahí antes de descartarlo aquí.`,
    );
  const message = "Se descartó el envío sin respuesta.";
  await change(ctx, invoice, { status: "REJECTED", message }, { discarded: true });
}

/** Registra la solicitud y la envía. La factura sigue vigente hasta que el SAT confirme. */
export async function cancelSaleInvoice(ctx: Ctx, id: string, input: CancelInput) {
  const found = await findInvoice(ctx, id, "STAMPED", "sale.cancelInvoice");
  swToken(found.environment);
  await db.$transaction(async (tx) => {
    // Timbrar bloquea las mismas ventas: no puede aparecer una sustituta mientras tanto.
    const saleIds = found.saleId
      ? [found.saleId]
      : found.paymentId
        ? await paidSales(tx, found.paymentId)
        : (await tx.globalInvoiceSale.findMany({ where: { invoiceId: id } })).map((s) => s.saleId);
    await lockSales(tx, saleIds);
    if (found.tripId) {
      await tx.$queryRaw`SELECT 1 FROM "Trip" WHERE "id" = ${found.tripId} FOR UPDATE`;
      const trip = await tx.trip.findUniqueOrThrow({ where: { id: found.tripId } });
      if (trip.status === "ON_ROUTE")
        throw new UserError(`${trip.folio} va en ruta con ella. Espera a que termine.`);
    }
    const { status, replaces, replacements } = await tx.saleInvoice.findUniqueOrThrow({
      where: { id },
      include: { replaces: true, replacements: true },
    });
    if (status !== "STAMPED") throw new UserError("El comprobante ya cambió de estado.");
    if (replaces?.status === "CANCELLING")
      throw new UserError(`Espera a que el SAT cancele ${replaces.folio}, al que sustituye.`);
    if (found.kind === "SALE" || found.kind === "GLOBAL")
      await checkDependents(tx, ctx.companyId, saleIds, found.uuid!);
    if (input.cancelReason === "04" && found.kind !== "GLOBAL")
      throw new UserError("El motivo 04 es solo para la factura global.");
    const replacement = replacements.find(isLive);
    if (replacement?.status === "PENDING")
      throw new UserError(`Primero consulta si se timbró ${replacement.folio}, que lo sustituye.`);
    if (!!replacement !== (input.cancelReason === "01"))
      throw new UserError(
        replacement
          ? `Ya lo sustituye ${replacement.folio}: el motivo es el 01.`
          : "Para el motivo 01, primero timbra el que sustituye a este.",
      );
    await tx.saleInvoice.update({
      where: { id },
      data: {
        ...input,
        status: "CANCELLING",
        cancelSentAt: null,
        receipt: null,
        message: "Solicitud por enviar.",
      },
    });
    await audit(tx, ctx, "update", "saleInvoice", id, {
      folio: found.folio,
      status: "CANCELLING",
      ...input,
    });
  });
  return syncCancellation(ctx, id);
}

/**
 * Envía la solicitud si el SAT aún no la tiene y pregunta el resultado.
 * Solo se cancela aquí cuando el SAT dice "Cancelado". Repetirlo no causa problemas.
 */
export async function syncCancellation(ctx: Ctx, id: string) {
  const { companyId } = ctx;
  const invoice = await findInvoice(ctx, id, "CANCELLING", "sale.stamp", "sale.cancelInvoice");
  const environment = swEnvironment();
  swToken(invoice.environment);
  const { Emisor, Receptor, Total } = JSON.parse(invoice.payload) as Cfdi;
  const uuid = invoice.uuid!;
  const seal = (invoice.stamp as Stamp).selloCFDI;

  const wait = async (message: string) => {
    await change(ctx, invoice, { message });
    return { id };
  };
  const cancelled = async () => {
    await change(
      ctx,
      invoice,
      { status: "CANCELLED", cancelledAt: new Date(), message: "" },
      { status: "CANCELLED" },
    );
    return { id };
  };
  const refused = async (message: string) => {
    await change(ctx, invoice, { status: "STAMPED", message }, { status: "STAMPED" });
    return { id };
  };

  let sentAt = invoice.cancelSentAt;
  // Sin el sello no se puede preguntar al SAT: solo queda que SW diga que ya estaba cancelada.
  if (!sentAt || !seal) {
    const replacement = await db.saleInvoice.findFirst({
      where: { companyId, replacesId: id, status: "STAMPED" },
    });
    const outcome = await swCancel(environment, {
      rfc: Emisor.Rfc,
      uuid,
      reason: invoice.cancelReason!,
      replacement: invoice.cancelReason === "01" ? (replacement?.uuid ?? undefined) : undefined,
    });
    if (outcome.status === "unknown") return wait(outcome.message);
    if (outcome.status === "rejected") return refused(`No se canceló. ${outcome.message}`);
    if (!sentAt) {
      sentAt = new Date();
      await change(ctx, invoice, { cancelSentAt: sentAt, receipt: outcome.receipt });
    }
    if (!seal && outcome.previous) return cancelled();
  }

  const sat = seal
    ? await satStatus(environment, {
        issuer: Emisor.Rfc,
        receiver: Receptor.Rfc,
        total: Total,
        uuid,
        seal,
      })
    : null;
  if (!sat) return wait("El SAT recibió la solicitud, pero aún no informa el resultado.");
  if (sat.cancelled) return cancelled();
  // Los primeros minutos el SAT puede contestar con el resultado de una solicitud anterior.
  const elapsed = Date.now() - sentAt.getTime();
  if (elapsed > HOUR / 6) {
    if (/rechazada/i.test(sat.cancellation))
      return refused("El cliente rechazó la cancelación; sigue vigente.");
    if (/vencido/i.test(sat.cancellation))
      return refused(
        "El cliente no respondió a tiempo; sigue vigente. Pídele que acepte y solicítala de nuevo.",
      );
  }
  if (!sat.cancellation && elapsed > 24 * HOUR)
    return refused("El SAT no tiene la solicitud; sigue vigente. Vuelve a pedirla.");
  return wait(
    /proceso/i.test(sat.cancellation)
      ? "En espera del cliente: tiene 3 días hábiles para aceptarla en su Buzón Tributario."
      : "El SAT recibió la solicitud; todavía aparece vigente.",
  );
}
