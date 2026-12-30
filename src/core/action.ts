import "server-only";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { getContext } from "./context";
import { ConfirmError, UserError } from "./errors";
import { can, type Permission } from "./permissions";

/** `confirm` es un aviso: se puede repetir la acción aceptándolo. `id`, el registro guardado. */
export type ActionResult = { error?: string; confirm?: string; id?: string };

type FullCtx = NonNullable<Awaited<ReturnType<typeof getContext>>>;

/** Crea una server action que valida sesión, permiso y datos antes de ejecutar `run`. */
export function action<S extends z.ZodType>(
  permission: Permission | null,
  schema: S,
  run: (ctx: FullCtx, input: z.output<S>) => Promise<unknown>,
) {
  return async (input: z.input<S>): Promise<ActionResult> => {
    const ctx = await getContext();
    if (!ctx) return { error: "Tu sesión terminó. Vuelve a entrar." };
    if (permission && !can(ctx.permissions, permission)) return { error: "No tienes permiso." };
    const parsed = schema.safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    let result: unknown;
    try {
      result = await run(ctx, parsed.data);
    } catch (e) {
      if (e instanceof UserError) return { error: e.message };
      if (e instanceof ConfirmError) return { confirm: e.message };
      const code = (e as { code?: string }).code;
      if (code === "P2002") return { error: "Ya existe un registro con esos datos." };
      if (code === "P2025") return { error: "El registro no existe." };
      throw e;
    }
    revalidatePath("/", "layout");
    return { id: (result as { id?: string } | undefined)?.id };
  };
}
