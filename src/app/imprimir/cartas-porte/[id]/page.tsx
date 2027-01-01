import { notFound } from "next/navigation";
import { renderSVG } from "uqr";
import { pageContext } from "@/core/context";
import { STATES, TAX_REGIMES, TRANSPORT_PERMITS, VEHICLE_CONFIGS } from "@/core/sat";
import { getWaybill } from "@/modules/distribution";
import { PrintDocument } from "@/ui/print-document";
import { SealSection } from "../../seal-section";

const nameOf = (names: Record<string, string>, code: string) =>
  names[code] ? `${code} · ${names[code]}` : code;

export default async function PrintWaybillPage({
  params,
}: PageProps<"/imprimir/cartas-porte/[id]">) {
  const ctx = await pageContext();
  const found = await getWaybill(ctx, (await params).id);
  if (!found?.uuid) notFound();
  const { cfdi, waybill, stamp } = found;
  const { Emisor } = cfdi;
  const truck = waybill?.Mercancias.Autotransporte;
  const cargos = waybill?.Mercancias.Mercancia ?? [];
  const many = (waybill?.Ubicaciones.length ?? 0) > 2;
  // El SAT la verifica con su identificador, la salida y el timbrado.
  const check =
    waybill &&
    `https://verificacfdi.facturaelectronica.sat.gob.mx/verificaccp/default.aspx?IdCCP=${waybill.IdCCP}&FechaOrig=${waybill.Ubicaciones[0].FechaHoraSalidaLlegada}&FechaTimb=${stamp.fechaTimbrado ?? ""}`;
  return (
    <PrintDocument
      company={{ name: Emisor.Nombre, taxId: Emisor.Rfc }}
      title={waybill ? "Carta Porte" : "Traslado"}
      folio={found.folio}
      date={cfdi.Fecha.replace("T", " ")}
      alert={
        found.status === "CANCELLED" ? "Cancelado" : found.test && "Prueba, sin validez fiscal"
      }
      facts={[
        ["Viaje", found.trip.folio],
        ["Tipo y moneda", "T · Traslado, XXX"],
        ["Receptor", `${cfdi.Receptor.Nombre}, ${cfdi.Receptor.Rfc}`],
        ["Régimen fiscal", nameOf(TAX_REGIMES, Emisor.RegimenFiscal)],
        ["Uso de CFDI", "S01 · Sin efectos fiscales"],
        ["Lugar de expedición", cfdi.LugarExpedicion],
        ["Exportación", "01 · No aplica"],
        ...(cfdi.CfdiRelacionados ?? []).map((r): [string, string] => [
          "Sustituye a",
          r.CfdiRelacionado[0].UUID,
        ]),
        ...(waybill && truck
          ? ([
              [
                "Versión y transporte internacional",
                `${waybill.Version}, ${waybill.TranspInternac}`,
              ],
              ["Operador", waybill.FiguraTransporte[0].NombreFigura],
              [
                "RFC y licencia del operador",
                `${waybill.FiguraTransporte[0].RFCFigura}, ${waybill.FiguraTransporte[0].NumLicencia}`,
              ],
              [
                "Vehículo",
                `${truck.IdentificacionVehicular.PlacaVM}, ${truck.IdentificacionVehicular.AnioModeloVM}`,
              ],
              [
                "Configuración",
                nameOf(VEHICLE_CONFIGS, truck.IdentificacionVehicular.ConfigVehicular),
              ],
              ["Peso bruto vehicular", `${truck.IdentificacionVehicular.PesoBrutoVehicular} t`],
              ["Permiso SICT", nameOf(TRANSPORT_PERMITS, truck.PermSCT)],
              ["Número de permiso", truck.NumPermisoSCT],
              [
                "Seguro de responsabilidad civil",
                `${truck.Seguros.AseguraRespCivil}, póliza ${truck.Seguros.PolizaRespCivil}`,
              ],
              ["Distancia total", `${waybill.TotalDistRec} km`],
              [
                "Peso bruto total",
                `${waybill.Mercancias.PesoBrutoTotal} ${waybill.Mercancias.UnidadPeso}`,
              ],
              ["Mercancías", waybill.Mercancias.NumTotalMercancias],
              [
                "Recolección o devolución",
                waybill.Mercancias.LogisticaInversaRecoleccionDevolucion,
              ],
            ] satisfies [string, string][])
          : []),
      ]}
      columns={[
        "Mercancía",
        "Clave SAT",
        "Cantidad",
        "Unidad",
        ...(waybill ? ["Peligroso", "Peso en kg"] : ["Importe"]),
      ]}
      rows={cfdi.Conceptos.map((c, i) => {
        const cargo = cargos.at(i);
        return [
          <>
            {c.Descripcion}
            {many &&
              cargo?.CantidadTransporta.map((q) => (
                <span key={q.IDDestino} className="block text-xs opacity-70">
                  {q.Cantidad} a {q.IDDestino}
                </span>
              ))}
          </>,
          c.ClaveProdServ,
          c.Cantidad,
          `${c.ClaveUnidad} ${c.Unidad ?? ""}`,
          ...(cargo ? [cargo.MaterialPeligroso ?? "No", cargo.PesoEnKg] : ["0"]),
        ];
      })}
      totals={waybill ? [] : [{ name: "Total", amount: "0" }]}
    >
      {waybill && (
        <section className="mt-4">
          <h2 className="font-semibold">Ubicaciones</h2>
          <table className="table table-sm">
            <thead>
              <tr>
                <th>Lugar</th>
                <th>Remitente o destinatario</th>
                <th>Domicilio</th>
                <th>Salida o llegada</th>
                <th className="text-right">Kilómetros</th>
              </tr>
            </thead>
            <tbody>
              {waybill.Ubicaciones.map((u) => (
                <tr key={u.IDUbicacion} className="break-inside-avoid">
                  <td>
                    {u.TipoUbicacion}
                    <br />
                    {u.IDUbicacion}
                  </td>
                  <td>
                    {u.NombreRemitenteDestinatario}
                    <br />
                    {u.RFCRemitenteDestinatario}
                  </td>
                  <td>
                    {[
                      u.Domicilio.Calle,
                      u.Domicilio.Referencia,
                      u.Domicilio.CodigoPostal,
                      nameOf(STATES, u.Domicilio.Estado),
                      u.Domicilio.Pais,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </td>
                  <td>{u.FechaHoraSalidaLlegada.replace("T", " ")}</td>
                  <td className="text-right tabular-nums">{u.DistanciaRecorrida}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {waybill && check && (
        <section className="mt-4 flex break-inside-avoid items-center gap-4 text-xs">
          {/* eslint-disable-next-line @next/next/no-img-element -- es un dato, no un archivo */}
          <img
            src={`data:image/svg+xml,${encodeURIComponent(renderSVG(check))}`}
            alt="Código QR para verificar la Carta Porte en el SAT"
            className="size-32 shrink-0"
          />
          <div className="min-w-0 break-all">
            <p className="font-semibold">Identificador de la Carta Porte (IdCCP)</p>
            <p>{waybill.IdCCP}</p>
          </div>
        </section>
      )}
      <SealSection uuid={found.uuid} stamp={stamp} />
    </PrintDocument>
  );
}
