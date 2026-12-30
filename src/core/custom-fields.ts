import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { CustomFieldEntity } from "@/generated/prisma/enums";
import { db, type Tx } from "./db";
import { UserError } from "./errors";

export const getCustomFields = (
  { companyId }: { companyId: string },
  entity: CustomFieldEntity,
  tx: Tx = db,
) =>
  tx.customField.findMany({
    where: { companyId, entity, active: true },
    select: { id: true, label: true, type: true, options: true, required: true },
    orderBy: [{ position: "asc" }, { label: "asc" }],
  });

const checks = {
  TEXT: [z.string().max(500), "admite hasta 500 caracteres"],
  NUMBER: [z.string().regex(/^-?\d{1,14}(\.\d{1,4})?$/), "debe ser un número, como 12.5"],
  DATE: [z.iso.date(), "debe ser una fecha válida"],
} as const;

/**
 * Valida lo que envió el formulario contra los campos activos de la empresa y devuelve
 * lo que se debe guardar. Conserva los valores de campos archivados.
 */
export async function resolveCustom(
  tx: Tx,
  ctx: { companyId: string },
  entity: CustomFieldEntity,
  raw: Record<string, string | boolean>,
  current: Prisma.JsonValue = {},
): Promise<Prisma.InputJsonObject> {
  const stored = current as Record<string, string | boolean>;
  const result = { ...stored };
  for (const { id, label, type, options, required } of await getCustomFields(ctx, entity, tx)) {
    if (type === "BOOLEAN") {
      result[id] = (raw[id] ?? stored[id]) === true;
      continue;
    }
    const value = String(raw[id] ?? stored[id] ?? "").trim();
    if (!value) {
      if (required) throw new UserError(`${label} es obligatorio.`);
      delete result[id];
      continue;
    }
    // Un valor que ya estaba se conserva aunque su opción se haya quitado.
    if (value !== stored[id]) {
      if (type === "SELECT") {
        if (!options.includes(value)) throw new UserError(`${label}: elige una opción de la lista.`);
      } else if (!checks[type][0].safeParse(value).success) {
        throw new UserError(`${label} ${checks[type][1]}.`);
      }
    }
    result[id] = value;
  }
  return result;
}
