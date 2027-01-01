import { pageContext } from "@/core/context";
import { hasKey, SupervisorKeyForm } from "@/modules/pos";
import { Sheet } from "@/ui/sheet";

export default async function SupervisorKeyPage() {
  const ctx = await pageContext("pos.supervise");
  return (
    <Sheet title="Clave de supervisor">
      <p className="border-b border-base-300 px-4 py-2 text-sm">
        {(await hasKey(ctx))
          ? `Ya tienes una clave en ${ctx.company.name}. Aquí la cambias.`
          : `Con ella autorizas abrir el cajón desde la sesión de un cajero de ${ctx.company.name}.`}{" "}
        No la compartas.
      </p>
      <SupervisorKeyForm />
    </Sheet>
  );
}
