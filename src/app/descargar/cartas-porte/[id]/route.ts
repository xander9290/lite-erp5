import type { NextRequest } from "next/server";
import { pageContext } from "@/core/context";
import { waybillFile } from "@/modules/distribution";

/** La ve la oficina o el chofer del viaje. */
export async function GET(
  request: NextRequest,
  { params }: RouteContext<"/descargar/cartas-porte/[id]">,
) {
  const ctx = await pageContext();
  const { id } = await params;
  const file = await waybillFile(ctx, id, request.nextUrl.searchParams.has("acuse"));
  if (!file) return new Response("No existe", { status: 404 });
  return new Response(file.content, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file.name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
