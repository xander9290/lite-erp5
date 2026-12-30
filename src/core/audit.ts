import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { Ctx } from "./context";
import type { Tx } from "./db";

/** Se llama dentro de la misma transacción que el cambio que registra. */
export function audit(
  tx: Tx,
  ctx: Pick<Ctx, "userId" | "companyId">,
  action: "create" | "update",
  entity: string,
  entityId: string,
  data?: Prisma.InputJsonObject,
) {
  return tx.auditLog.create({
    data: { userId: ctx.userId, companyId: ctx.companyId, action, entity, entityId, data },
  });
}
