import type { NextRequest } from "next/server";
import { pageContext } from "@/core/context";
import { invoiceFile } from "@/modules/invoicing";

export async function GET(
  request: NextRequest,
  { params }: RouteContext<"/descargar/facturas/[id]">,
) {
  const ctx = await pageContext("sale.read");
  const { id } = await params;
  const file = await invoiceFile(ctx, id, request.nextUrl.searchParams.has("acuse"));
  if (!file) return new Response("No existe", { status: 404 });
  return new Response(file.content, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file.name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
