"use server";
import { z } from "zod";
import { action } from "@/core/action";
import {
  cashMoveSchema,
  closeSchema,
  drawerSchema,
  openSchema,
  reasonSchema,
  registerSchema,
  tableSchema,
} from "./schemas";
import * as service from "./service";

const id = z.string().min(1);

export const saveRegister = action(
  "pos.supervise",
  z.object({ id: id.nullable(), values: registerSchema }),
  (ctx, { id, values }) => service.saveRegister(ctx, id, values),
);

export const saveTable = action(
  "pos.supervise",
  z.object({ id: id.nullable(), values: tableSchema }),
  (ctx, { id, values }) => service.saveTable(ctx, id, values),
);

export const openShift = action("pos.use", openSchema, service.openShift);

/** El servicio exige supervisar para un retiro o un turno ajeno. */
export const addCashMove = action(
  "pos.use",
  z.object({ shiftId: id, values: cashMoveSchema }),
  (ctx, { shiftId, values }) => service.addCashMove(ctx, shiftId, values),
);

export const openDrawer = action(
  "pos.supervise",
  z.object({ id, values: drawerSchema }),
  (ctx, { id, values }) => service.openShiftDrawer(ctx, id, values.reason),
);

export const cancelCashMove = action(
  "pos.supervise",
  z.object({ id, confirmed: z.boolean() }),
  (ctx, { id, confirmed }) => service.cancelCashMove(ctx, id, confirmed),
);

export const payTips = action(
  "pos.supervise",
  z.object({ shiftId: id, waiterId: id, confirmed: z.boolean() }),
  (ctx, { shiftId, waiterId, confirmed }) => service.payTips(ctx, shiftId, waiterId, confirmed),
);

export const cancelTip = action(
  "pos.supervise",
  z.object({ id, confirmed: z.boolean() }),
  (ctx, { id, confirmed }) => service.cancelTip(ctx, id, confirmed),
);

export const closeShift = action(
  "pos.use",
  z.object({ id, values: closeSchema, confirmed: z.boolean() }),
  (ctx, { id, values, confirmed }) => service.closeShift(ctx, id, values.countedCash, confirmed),
);

export const explainDifference = action(
  "pos.use",
  z.object({ id, values: reasonSchema }),
  (ctx, { id, values }) => service.explainDifference(ctx, id, values.differenceReason),
);
