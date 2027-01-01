import "server-only";
import type { z } from "zod";
import { audit } from "@/core/audit";
import { cashShift } from "@/core/cash-shift";
import type { Ctx } from "@/core/context";
import { today } from "@/core/dates";
import { db, type Tx } from "@/core/db";
import { ConfirmError, UserError } from "@/core/errors";
import { billLabel } from "@/core/menu";
import { Decimal, formatMoney } from "@/core/money";
import { openDrawer } from "@/modules/devices";
import { kitchenAreas } from "@/modules/products";
import { billBoard, kitchenState, lockBill } from "./bills";
import type { sendOutSchema, settleSchema } from "./schemas";
import { confirmIn, LONG, savePayment } from "./service";

/** Cuentas a domicilio sin cobrar: las que esperan salir y las que lleva cada repartidor. */
export async function deliveryBoard(ctx: Ctx) {
  const cards = (await billBoard(ctx)).others.flatMap(({ delivery, ...b }) =>
    delivery ? { ...b, ...delivery } : [],
  );
  const out = Map.groupBy(
    cards.filter((c) => c.driver),
    (c) => c.driver!.id,
  );
  return {
    waiting: cards.filter((c) => !c.driver),
    couriers: [...out].map(([id, cards]) => {
      const total = cards.reduce((sum, c) => sum.plus(c.amount), new Decimal(0));
      return {
        id,
        name: cards[0].driver!.name,
        amount: total.toFixed(2),
        total: formatMoney(total),
        cards,
      };
    }),
  };
}

export type DeliveryBoardData = Awaited<ReturnType<typeof deliveryBoard>>;

/** El repartidor sale con una o varias cuentas. */
export function sendOut(
  ctx: Ctx,
  { driverId, ids }: z.output<typeof sendOutSchema>,
  confirmed = false,
) {
  const { companyId } = ctx;
  return db.$transaction(async (tx) => {
    const driver = await tx.driver.findFirst({
      where: { id: driverId, companyId, active: true },
    });
    if (!driver) throw new UserError("El repartidor no existe o está archivado.");
    const areaOf = await kitchenAreas(companyId, tx);
    const cooking: string[] = [];
    // Siempre en el mismo orden: dos salidas a la vez se esperarían una a la otra.
    for (const id of [...new Set(ids)].sort()) {
      const { bill } = await lockBill(tx, ctx, id);
      const label = billLabel({ ...bill, table: null });
      if (bill.type !== "DELIVERY") throw new UserError(`${label} no es a domicilio.`);
      if (bill.leftAt) throw new UserError(`${label} ya salió.`);
      const lines = await tx.saleLine.findMany({
        where: { saleId: id, companyId },
        include: { sent: true, product: true },
      });
      const state = kitchenState(lines, areaOf);
      if (state === "UNSENT")
        throw new UserError(`${label} tiene algo sin enviar a la cocina. Ábrela y envíalo.`);
      if (state === "COOKING") cooking.push(label);
      await tx.bill.update({ where: { saleId: id }, data: { driverId, leftAt: new Date() } });
      await audit(tx, ctx, "update", "sale", id, { courier: driver.name });
    }
    if (cooking.length && !confirmed)
      throw new ConfirmError(`La cocina aún no marca listo: ${cooking.join(", ")}.`);
    return { id: driverId };
  }, LONG);
}

/** No se entregó, o salió por error: vuelve a las que esperan. */
export function undoSendOut(ctx: Ctx, id: string, confirmed = false) {
  return db.$transaction(async (tx) => {
    const { bill } = await lockBill(tx, ctx, id);
    if (!bill.leftAt) throw new UserError("Esta cuenta no ha salido.");
    if (!confirmed)
      throw new ConfirmError("Vuelve a las que esperan salir, y no se cobra al liquidar.");
    await tx.bill.update({ where: { saleId: id }, data: { driverId: null, leftAt: null } });
    await audit(tx, ctx, "update", "sale", id, { courier: null });
    return { id };
  }, LONG);
}

/** Turno de quien recibe el dinero, que debe ser de la sucursal activa. */
async function receivingShift(tx: Tx, ctx: Ctx) {
  const id = await cashShift(tx, ctx, today());
  if (!id) throw new UserError("Abre tu turno para recibir el dinero.");
  const shift = await tx.shift.findUniqueOrThrow({ where: { id }, include: { warehouse: true } });
  if (shift.warehouse.branchId !== ctx.branchId)
    throw new UserError("Tu turno es de otra sucursal.");
  return shift;
}

/** Al regresar, todo lo que llevaba se cobra en efectivo en el turno de quien lo recibe. */
export function settleCourier(
  ctx: Ctx,
  { driverId, total }: z.output<typeof settleSchema>,
  confirmed = false,
) {
  const { companyId, branchId } = ctx;
  return db.$transaction(async (tx) => {
    const shift = await receivingShift(tx, ctx);
    const out = await tx.bill.findMany({
      where: { companyId, driverId, sale: { status: "DRAFT", warehouse: { branchId } } },
      include: { driver: true },
      orderBy: { saleId: "asc" },
    });
    if (!out.length) throw new UserError("Este repartidor ya no lleva cuentas.");
    const { name } = out[0].driver!;
    const date = today();
    let sum = new Decimal(0);
    for (const { saleId } of out) {
      await lockBill(tx, ctx, saleId);
      await tx.sale.update({
        where: { id: saleId },
        data: { shiftId: shift.id, date: new Date(date) },
      });
      await confirmIn(tx, ctx, saleId, confirmed, true);
      const sale = await tx.sale.findUniqueOrThrow({ where: { id: saleId } });
      sum = sum.plus(sale.total);
      if (!sale.total.isZero())
        await savePayment(
          tx,
          ctx,
          sale,
          { date, method: "CASH", reference: "" },
          [{ sale, amount: sale.total }],
          { shiftId: shift.id, received: sale.total },
        );
    }
    if (!sum.equals(total))
      throw new UserError(
        `Lo que lleva ${name} cambió: ahora son ${formatMoney(sum)}. Revísalo antes de liquidar.`,
      );
    if (!confirmed)
      throw new ConfirmError(
        `${name} entrega ${formatMoney(sum)} en efectivo, que entran a tu turno ${shift.folio}.`,
      );
    await openDrawer(tx, companyId, shift.registerId, `Liquidación de ${name}`);
    return { id: driverId };
  }, LONG);
}
