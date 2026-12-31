import type { NextRequest } from "next/server";
import { pageContext } from "@/core/context";
import { readEvidence } from "@/modules/distribution";

/** Foto o firma de una entrega. El permiso se revisa al leerla: la oficina o su chofer. */
export async function GET(
  _: NextRequest,
  { params }: RouteContext<"/descargar/entregas/[id]/[tipo]">,
) {
  const ctx = await pageContext();
  const { id, tipo } = await params;
  const image = (tipo === "foto" || tipo === "firma") && (await readEvidence(ctx, id, tipo));
  if (!image) return new Response("No existe o no se pudo leer.", { status: 404 });
  return new Response(image, {
    headers: {
      "Content-Type": tipo === "foto" ? "image/jpeg" : "image/png",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
