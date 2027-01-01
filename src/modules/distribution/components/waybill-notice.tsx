import Link from "next/link";
import { Rows } from "@/ui/document-view";
import { Sheet } from "@/ui/sheet";
import type { tripWaybill } from "../waybill";

type Props = NonNullable<Awaited<ReturnType<typeof tripWaybill>>>;

/** Qué le falta a un viaje para su Carta Porte; nada si no la necesita. */
export function WaybillNotice({ needed, missing, origins, special }: Props) {
  const warnings = [
    special.length > 0 &&
      `Lleva material peligroso o medicamentos: ${special.join(", ")}. Su Carta Porte todavía no se timbra desde aquí, y los medicamentos la necesitan en cualquier ruta.`,
    needed &&
      origins.length > 1 &&
      `Lleva mercancía de varias sucursales: ${origins.join(", ")}. Haz un viaje por cada una.`,
    needed && !missing.length && "Ya tiene todos sus datos. Todavía no se timbra desde aquí.",
  ].filter((w) => w !== false && w !== null);
  if (!warnings.length && !needed) return null;
  return (
    <Sheet title="Carta Porte">
      {warnings.map((w) => (
        <p key={w} className="px-4 py-3 text-sm">
          {w}
        </p>
      ))}
      {needed && missing.length > 0 && (
        <Rows
          rows={missing}
          columns={[
            {
              label: "Dónde",
              render: (m) =>
                m.href ? (
                  <Link href={m.href} className="link">
                    {m.label}
                  </Link>
                ) : (
                  m.label
                ),
            },
            { label: "Qué falta", render: (m) => m.items.join(", ") },
          ]}
        />
      )}
    </Sheet>
  );
}
