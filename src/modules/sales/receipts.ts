import "server-only";
import { UserError } from "@/core/errors";
import type { Ctx } from "@/core/context";
import { formatDateTime } from "@/core/dates";
import { db, type Tx } from "@/core/db";
import { billLabel, orderLabel } from "@/core/menu";
import { formatPhone } from "@/core/phone";
import { printersFor, queuePrint, registerPrinter, type PrintLine } from "@/modules/devices";
import { getBill } from "./bills";
import { getTicket, takeOriginal } from "./counter";

/** Un ticket o una cuenta, igual en el navegador que en la impresora. */
export type ReceiptData = {
  title: string;
  company: { name: string; taxId: string | null };
  branch: { name: string; address: string | null };
  /** Avisos del encabezado, como COPIA. */
  marks: string[];
  facts: (readonly [string, string])[];
  lines: {
    id: string;
    name: string;
    detail: string[];
    quantity: string;
    price: string;
    discount: string;
    total: string;
  }[];
  total: string;
  /** Pagos, cambio e impuestos. */
  amounts: { name: string; amount: string }[];
  goodbye: string;
};

const companyOf = (tx: Tx, { companyId }: Ctx) =>
  tx.company.findUniqueOrThrow({
    where: { id: companyId },
    select: { name: true, taxId: true },
  });

/** Ticket de una venta cobrada. La primera vez es el original; después, copia. */
export async function ticketReceipt(
  ctx: Ctx,
  id: string,
  tx: Tx = db,
): Promise<ReceiptData | null> {
  const sale = await getTicket(ctx, id, tx);
  if (!sale) return null;
  const isCopy = !(await takeOriginal(ctx, id, tx));
  return {
    title: `Ticket ${sale.folio}`,
    company: await companyOf(tx, ctx),
    branch: sale.branch,
    marks: [...(isCopy ? ["COPIA"] : []), ...(sale.cancelled ? ["CANCELADA"] : [])],
    facts: [
      ...(sale.order ? [["Orden", sale.order.replace("Orden ", "")] as const] : []),
      ["Folio", sale.folio],
      ["Fecha", sale.at],
      ["Caja", sale.register],
      ...(sale.bill && sale.waiter
        ? [["Cuenta", sale.bill] as const, ["Mesero", sale.waiter] as const]
        : []),
      [sale.bill ? "Cobró" : "Atendió", sale.cashier],
      ...(sale.isGeneric ? [] : [["Cliente", sale.customer] as const]),
      ...(!sale.isGeneric && sale.customerTaxId ? [["RFC", sale.customerTaxId] as const] : []),
    ],
    lines: sale.lines,
    total: sale.total,
    amounts: [
      ...(sale.tip ? [{ name: "Propina", amount: sale.tip }] : []),
      ...sale.payments,
      { name: "Cambio", amount: sale.change },
      ...sale.taxes.map((t) => ({ name: `Incluye ${t.name}`, amount: t.amount })),
    ],
    goodbye: "Gracias por su compra",
  };
}

/** La cuenta que se lleva a la mesa antes de cobrar. */
export async function billReceipt(ctx: Ctx, id: string): Promise<ReceiptData | null> {
  const bill = await getBill(ctx, id);
  if (!bill?.isOpen) return null;
  return {
    title: `Cuenta ${bill.folio}`,
    company: await companyOf(db, ctx),
    branch: bill.branch,
    marks: ["CUENTA POR PAGAR"],
    facts: [
      ...(bill.order ? [["Orden", bill.order.replace("Orden ", "")] as const] : []),
      ["Folio", bill.folio],
      ["Abierta", bill.openedAt],
      ["Cuenta", bill.label],
      ["Mesero", bill.waiter],
      ...(bill.bill.phone ? [["Teléfono", formatPhone(bill.bill.phone)] as const] : []),
      ...(bill.bill.address ? [["Entregar en", bill.bill.address] as const] : []),
    ],
    lines: bill.receipt,
    total: bill.total,
    amounts: [],
    goodbye: "No es un comprobante de pago",
  };
}

const receiptLines = (r: ReceiptData): PrintLine[] => [
  { text: r.company.name, center: true, bold: true, big: true },
  ...(r.company.taxId ? [{ text: `RFC: ${r.company.taxId}`, center: true }] : []),
  { text: [r.branch.name, r.branch.address].filter(Boolean).join(", "), center: true },
  ...r.marks.map((text) => ({ text, center: true, bold: true })),
  "---",
  ...r.facts.map(([label, value]) => ({ text: `${label}: ${value}` })),
  "---",
  ...r.lines.flatMap((l) => [
    { text: l.name },
    ...l.detail.map((d) => ({ text: `- ${d}` })),
    {
      left: `${l.quantity} × ${l.price}${l.discount && ` (desc. ${l.discount})`}`,
      right: l.total,
    },
  ]),
  "---",
  { left: "TOTAL", right: r.total, bold: true },
  ...r.amounts.map((a) => ({ left: a.name, right: a.amount })),
  "",
  { text: r.goodbye, center: true },
];

/** Manda el ticket a la impresora de una caja. Devuelve `false` si no tiene. */
export async function queueTicket(tx: Tx, ctx: Ctx, id: string, registerId: string) {
  const printer = await registerPrinter(tx, ctx.companyId, registerId);
  const receipt = printer && (await ticketReceipt(ctx, id, tx));
  if (!receipt) return false;
  await queuePrint(tx, printer, receipt.title, receiptLines(receipt));
  return true;
}

/** Repite un ticket en la caja donde tiene su turno. */
export async function printTicket(ctx: Ctx, id: string) {
  const { companyId, userId } = ctx;
  const shift = await db.shift.findFirst({
    where: { companyId, cashierId: userId, closedAt: null },
  });
  const sent = shift && (await db.$transaction((tx) => queueTicket(tx, ctx, id, shift.registerId)));
  if (!sent) throw new UserError("Tu caja no tiene una impresora activa.");
}

const billPrinter = async ({ companyId }: Ctx, branchId: string) =>
  (await printersFor(db, companyId, branchId, { printsBills: true })).at(0);

export const hasBillPrinter = async (ctx: Ctx, branchId: string) =>
  !!(await billPrinter(ctx, branchId));

export async function printBill(ctx: Ctx, id: string) {
  const receipt = await billReceipt(ctx, id);
  if (!receipt) throw new UserError("La cuenta ya no está abierta.");
  const sale = await db.sale.findUniqueOrThrow({ where: { id }, include: { warehouse: true } });
  const printer = await billPrinter(ctx, sale.warehouse.branchId);
  if (!printer) throw new UserError("La sucursal no tiene una impresora de cuentas activa.");
  await queuePrint(db, printer, receipt.title, receiptLines(receipt));
}

type Dish = { name: string; quantity: string; detail: string[] };

/** Comanda en papel, en cada impresora del área. Con `cancelled`, avisa de lo que ya no se hace. */
export async function queueKitchen(
  tx: Tx,
  companyId: string,
  { saleId, areaId, cancelled }: { saleId: string; areaId: string; cancelled?: string },
  dishes: Dish[],
) {
  const sale = await tx.sale.findUniqueOrThrow({
    where: { id: saleId, companyId },
    include: {
      warehouse: true,
      bill: { include: { table: true } },
      attendedBy: { include: { user: true } },
    },
  });
  const label = sale.bill ? billLabel(sale.bill) : sale.folio;
  const mark = cancelled === undefined ? "Comanda" : "Cancelación";
  for (const printer of await printersFor(tx, companyId, sale.warehouse.branchId, {
    areas: { some: { id: areaId } },
  }))
    await queuePrint(tx, printer, `${mark} ${label}`, [
      ...(cancelled === undefined
        ? []
        : [{ text: "CANCELADO", center: true, bold: true, big: true }]),
      ...(sale.orderNumber
        ? [{ text: orderLabel(sale.orderNumber), center: true, bold: true, big: true }]
        : []),
      { text: label, center: true, bold: true, big: true },
      { text: `${sale.attendedBy.user.name} · ${formatDateTime(new Date())}`, center: true },
      ...(sale.bill?.guests ? [{ text: `${sale.bill.guests} personas`, center: true }] : []),
      "---",
      ...dishes.flatMap((d) => [
        { text: `${d.quantity} ${d.name}`, bold: true, big: true },
        ...d.detail.map((text) => ({ text: `- ${text}`, bold: true })),
      ]),
      ...(cancelled ? ["---" as const, { text: `Motivo: ${cancelled}` }] : []),
    ]);
}
