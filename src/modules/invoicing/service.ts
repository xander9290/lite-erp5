import "server-only";
import { audit } from "@/core/audit";
import type { Ctx } from "@/core/context";
import { addDays } from "@/core/dates";
import { db, type Tx } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import { Decimal, formatMoney } from "@/core/money";
import { can } from "@/core/permissions";
import { documentFolio } from "@/core/sequence";
import { Prisma } from "@/generated/prisma/client";
import { paymentTotal, receivedAmounts } from "./amounts";
import type { CreditInput, InvoiceInput, PaymentInput } from "./schemas";

const zero = new Decimal(0);

/** Recepciones vigentes, con lo necesario para saber cuánto valen. */
export const receivedLines = {
  lines: {
    include: { purchaseLine: true, returns: { where: { return: { cancelledAt: null } } } },
  },
} satisfies Prisma.ReceiptInclude;

/** Recepciones y devoluciones bloquean su compra, así que lo recibido no cambia mientras tanto. */
async function lockPurchase(tx: Tx, companyId: string, id: string) {
  await tx.$queryRaw`SELECT 1 FROM "Purchase" WHERE "id" = ${id} FOR UPDATE`;
  const purchase = await tx.purchase.findFirst({ where: { id, companyId } });
  if (!purchase) throw new UserError("La compra no existe.");
  return purchase;
}

/** Siempre en el mismo orden, para que dos pagos simultáneos no se esperen entre sí. */
async function lockInvoices(tx: Tx, companyId: string, ids: string[]) {
  if (ids.length)
    await tx.$queryRaw`SELECT 1 FROM "SupplierInvoice" WHERE "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`;
  return tx.supplierInvoice.findMany({ where: { companyId, id: { in: ids } } });
}

async function lockInvoice(tx: Tx, companyId: string, id: string) {
  const [invoice] = await lockInvoices(tx, companyId, [id]);
  if (!invoice) throw new UserError("La factura no existe.");
  return invoice;
}

/** Bloquea la factura y su compra; la compra va primero, como al recibir. */
async function lockWithPurchase(tx: Tx, companyId: string, id: string) {
  const found = await tx.supplierInvoice.findFirst({ where: { id, companyId } });
  if (!found) throw new UserError("La factura no existe.");
  await lockPurchase(tx, companyId, found.purchaseId);
  return lockInvoice(tx, companyId, id);
}

/** Valida que las recepciones se puedan facturar y calcula lo que valen. */
async function expectedTotal(
  tx: Tx,
  companyId: string,
  purchaseId: string,
  receiptIds: string[],
  invoiceId: string | null,
) {
  const receipts = await tx.receipt.findMany({
    where: { companyId, purchaseId, cancelledAt: null, id: { in: receiptIds } },
    include: {
      ...receivedLines,
      invoices: {
        where: { invoice: { status: { not: "CANCELLED" }, NOT: { id: invoiceId ?? "" } } },
        include: { invoice: true },
      },
    },
  });
  if (receipts.length !== new Set(receiptIds).size)
    throw new UserError("Una recepción no existe o está anulada.");
  const taken = receipts.find((r) => r.invoices.length);
  if (taken)
    throw new UserError(`${taken.folio} ya está en la factura ${taken.invoices[0].invoice.folio}.`);
  // Cada recepción se redondea por separado, igual que se muestra al elegirla.
  return receipts.reduce((sum, r) => sum.plus(receivedAmounts(r.lines).total), zero);
}

export function saveInvoice(
  ctx: Ctx,
  { id, purchaseId }: { id: string | null; purchaseId: string },
  { receiptIds, ...input }: InvoiceInput,
) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const purchase = await lockPurchase(tx, companyId, purchaseId);
    if (id) {
      const current = await lockInvoice(tx, companyId, id);
      if (current.purchaseId !== purchaseId) throw new UserError("La factura es de otra compra.");
      if (current.status !== "DRAFT") throw new UserError("Solo se puede editar un borrador.");
    }
    if (purchase.status !== "CONFIRMED") throw new UserError("La compra no está confirmada.");
    const { supplierId, supplierName } = purchase;
    const expected = await expectedTotal(tx, companyId, purchaseId, receiptIds, id);
    const repeated = await tx.supplierInvoice.findFirst({
      where: {
        companyId,
        status: { not: "CANCELLED" },
        NOT: { id: id ?? "" },
        OR: [
          { supplierId, reference: input.reference },
          ...(input.uuid ? [{ uuid: input.uuid }] : []),
        ],
      },
    });
    if (repeated)
      throw new UserError(`Esa factura del proveedor ya está registrada como ${repeated.folio}.`);
    const data = { ...input, date: new Date(input.date), supplierId, supplierName, expected };
    const invoice = id
      ? await tx.supplierInvoice.update({ where: { id, companyId }, data })
      : await tx.supplierInvoice.create({
          data: {
            ...data,
            companyId,
            purchaseId,
            folio: await documentFolio(tx, companyId, "supplierInvoice", "FPR/"),
          },
        });
    await tx.supplierInvoiceReceipt.deleteMany({ where: { invoiceId: invoice.id, companyId } });
    await tx.supplierInvoiceReceipt.createMany({
      data: [...new Set(receiptIds)].map((receiptId) => ({
        invoiceId: invoice.id,
        companyId,
        receiptId,
      })),
    });
    await audit(tx, ctx, id ? "update" : "create", "supplierInvoice", invoice.id, {
      ...input,
      folio: invoice.folio,
      supplierId,
      receiptIds: [...receiptIds].sort(),
    });
    return invoice;
  });
}

export function confirmInvoice(ctx: Ctx, id: string) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const invoice = await lockWithPurchase(tx, companyId, id);
    const { folio, purchaseId, supplierId, total, date } = invoice;
    if (invoice.status !== "DRAFT") throw new UserError("La factura ya no es un borrador.");
    const covered = await tx.supplierInvoiceReceipt.findMany({ where: { invoiceId: id } });
    // Pudo haber devoluciones desde que se guardó.
    const expected = await expectedTotal(
      tx,
      companyId,
      purchaseId,
      covered.map((c) => c.receiptId),
      id,
    );
    if (!total.equals(expected) && !invoice.differenceReason)
      throw new UserError(
        `La factura dice ${formatMoney(total)} y lo recibido vale ${formatMoney(expected)}. Escribe el motivo de la diferencia y guarda.`,
      );
    const { supplierTerm } = await tx.contact.findUniqueOrThrow({
      where: { id: supplierId },
      include: { supplierTerm: true },
    });
    const day = date.toISOString().slice(0, 10);
    await tx.supplierInvoice.update({
      where: { id },
      data: {
        status: "CONFIRMED",
        confirmedAt: new Date(),
        expected,
        balance: total,
        dueDate: new Date(addDays(day, supplierTerm?.days ?? 0)),
      },
    });
    await audit(tx, ctx, "update", "supplierInvoice", id, {
      folio,
      status: "CONFIRMED",
      total: total.toFixed(2),
    });
  });
}

/** Un borrador lo cancela quien edita; una confirmada, quien confirma. */
export function cancelInvoice(ctx: Ctx, id: string, confirmed = false) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const { status, folio } = await lockWithPurchase(tx, companyId, id);
    if (status === "CANCELLED") throw new UserError("Esta factura ya está cancelada.");
    if (
      !can(
        ctx.permissions,
        status === "DRAFT" ? "supplierInvoice.write" : "supplierInvoice.confirm",
      )
    )
      throw new UserError("No tienes permiso para cancelar esta factura.");
    const active = { invoiceId: id, companyId };
    const payments = await tx.supplierPaymentLine.count({
      where: { ...active, payment: { cancelledAt: null } },
    });
    const credits = await tx.supplierCredit.count({ where: { ...active, cancelledAt: null } });
    if (payments || credits) throw new UserError("Anula primero sus pagos y notas de crédito.");
    if (!confirmed)
      throw new ConfirmError(
        `Se cancelará ${folio} y sus recepciones se podrán facturar de nuevo.`,
      );
    await tx.supplierInvoice.update({
      where: { id },
      data: { status: "CANCELLED", cancelledAt: new Date(), balance: 0 },
    });
    await audit(tx, ctx, "update", "supplierInvoice", id, { folio, status: "CANCELLED" });
  });
}

const addToBalance = (tx: Tx, id: string, amount: Decimal) =>
  tx.supplierInvoice.update({ where: { id }, data: { balance: { increment: amount } } });

export function addCredit(ctx: Ctx, invoiceId: string, input: CreditInput) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const invoice = await lockInvoice(tx, companyId, invoiceId);
    if (invoice.status !== "CONFIRMED") throw new UserError("La factura no está confirmada.");
    const { _sum } = await tx.supplierCredit.aggregate({
      where: { invoiceId, companyId, cancelledAt: null },
      _sum: { amount: true },
    });
    const left = invoice.total.minus(_sum.amount ?? 0);
    if (left.lessThan(input.amount))
      throw new UserError(
        `Las notas pasarían del total de la factura. Quedan ${formatMoney(left)}.`,
      );
    const credit = await tx.supplierCredit.create({
      data: {
        ...input,
        date: new Date(input.date),
        companyId,
        invoiceId,
        folio: await documentFolio(tx, companyId, "supplierCredit", "NCP/"),
      },
    });
    await addToBalance(tx, invoiceId, credit.amount.negated());
    await audit(tx, ctx, "create", "supplierCredit", credit.id, {
      ...input,
      folio: credit.folio,
      invoice: invoice.folio,
    });
    return credit;
  });
}

export function cancelCredit(ctx: Ctx, id: string, confirmed = false) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const found = await tx.supplierCredit.findFirst({ where: { id, companyId } });
    if (!found) throw new UserError("La nota de crédito no existe.");
    await lockInvoice(tx, companyId, found.invoiceId);
    // Se vuelve a leer con la factura bloqueada, por si otro la anuló mientras tanto.
    const { folio, amount, cancelledAt } = await tx.supplierCredit.findUniqueOrThrow({
      where: { id },
    });
    if (cancelledAt) throw new UserError("Ya está anulada.");
    if (!confirmed) throw new ConfirmError(`Se anulará ${folio} por ${formatMoney(amount)}.`);
    await tx.supplierCredit.update({ where: { id }, data: { cancelledAt: new Date() } });
    await addToBalance(tx, found.invoiceId, amount);
    await audit(tx, ctx, "update", "supplierCredit", id, { folio, status: "CANCELLED" });
  });
}

/** `expected` es el total que vio quien paga; si los saldos cambiaron, no coincide. */
export function addPayment(ctx: Ctx, supplierId: string, input: PaymentInput, expected: string) {
  const { companyId } = ctx;
  const { amounts, ...fields } = input;
  const wanted = Object.entries(amounts).filter(([, a]) => Number(a) > 0);
  return db.$transaction(async (tx) => {
    if (!wanted.length) throw new UserError("Escribe el importe de al menos una factura.");
    const invoices = await lockInvoices(
      tx,
      companyId,
      wanted.map(([id]) => id),
    );
    const lines = wanted.map(([invoiceId, text]) => {
      const invoice = invoices.find((i) => i.id === invoiceId);
      if (invoice?.supplierId !== supplierId || invoice.status !== "CONFIRMED")
        throw new UserError("Una factura no es de este proveedor o no está confirmada.");
      const credit = invoice.balance.isNegative();
      if (invoice.balance.abs().lessThan(text))
        throw new UserError(
          `${invoice.folio}: el importe pasa del saldo ${credit ? "a favor" : "pendiente"}, ${formatMoney(invoice.balance.abs())}.`,
        );
      const amount = new Decimal(text);
      return { invoiceId, credit, amount: credit ? amount.negated() : amount };
    });
    const total = paymentTotal(
      lines.map((l) => ({ id: l.invoiceId, credit: l.credit })),
      amounts,
    );
    if (!total.equals(expected))
      throw new UserError("Los saldos cambiaron. Recarga la página y revisa los importes.");
    const payment = await tx.supplierPayment.create({
      data: {
        ...fields,
        date: new Date(fields.date),
        companyId,
        supplierId,
        supplierName: invoices[0].supplierName,
        amount: total,
        folio: await documentFolio(tx, companyId, "supplierPayment", "PAG/"),
      },
    });
    await tx.supplierPaymentLine.createMany({
      data: lines.map(({ invoiceId, amount }) => ({
        paymentId: payment.id,
        companyId,
        invoiceId,
        amount,
      })),
    });
    for (const l of lines) await addToBalance(tx, l.invoiceId, l.amount.negated());
    await audit(tx, ctx, "create", "supplierPayment", payment.id, {
      ...fields,
      folio: payment.folio,
      supplierId,
      amount: total.toFixed(2),
      invoices: Object.fromEntries(
        lines.map((l) => [invoices.find((i) => i.id === l.invoiceId)!.folio, l.amount.toFixed(2)]),
      ),
    });
    return payment;
  });
}

export function cancelPayment(ctx: Ctx, id: string, confirmed = false) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const found = await tx.supplierPayment.findFirst({
      where: { id, companyId },
      include: { lines: true },
    });
    if (!found) throw new UserError("El pago no existe.");
    await lockInvoices(
      tx,
      companyId,
      found.lines.map((l) => l.invoiceId),
    );
    // Se vuelve a leer con las facturas bloqueadas, por si otro lo anuló mientras tanto.
    const { folio, cancelledAt } = await tx.supplierPayment.findUniqueOrThrow({ where: { id } });
    if (cancelledAt) throw new UserError("Ya está anulado.");
    if (!confirmed)
      throw new ConfirmError(`Se anulará ${folio} y sus facturas recuperarán el saldo.`);
    await tx.supplierPayment.update({ where: { id }, data: { cancelledAt: new Date() } });
    for (const l of found.lines) await addToBalance(tx, l.invoiceId, l.amount);
    await audit(tx, ctx, "update", "supplierPayment", id, { folio, status: "CANCELLED" });
  });
}
