import { reportSchema, serveBridge } from "@/modules/devices";

/** Aquí pregunta el puente de cada local; entra con su clave, no con un usuario. */
export async function POST(request: Request) {
  const key = /^Bearer ([\w-]{20,100})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  const report = reportSchema.safeParse(await request.json().catch(() => null));
  if (key && !report.success) return Response.json({ error: "Datos inválidos" }, { status: 400 });
  const served =
    key && report.success && (await serveBridge(key, report.data, { signal: request.signal }));
  return served
    ? Response.json(served)
    : Response.json({ error: "La clave no sirve o el puente está archivado." }, { status: 401 });
}
