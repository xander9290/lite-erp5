import type { Stamp } from "@/modules/invoicing";

/** Pie de un CFDI impreso: código QR, sellos y datos del timbrado. */
export function SealSection({ uuid, stamp }: { uuid: string; stamp: Stamp }) {
  const seals = [
    ["Sello digital del CFDI", stamp.selloCFDI],
    ["Sello del SAT", stamp.selloSAT],
    ["Cadena original del timbre", stamp.cadenaOriginalSAT],
  ].filter(([, value]) => value);
  return (
    <>
      <section className="mt-6 flex break-inside-avoid gap-4 border-t border-base-300 pt-4 text-[0.6rem]">
        {stamp.qrCode && (
          // eslint-disable-next-line @next/next/no-img-element -- es un dato, no un archivo
          <img
            src={`data:image/png;base64,${stamp.qrCode}`}
            alt="Código QR para verificar el comprobante en el SAT"
            className="size-32 shrink-0"
          />
        )}
        <dl className="min-w-0 space-y-1 break-all">
          <div>
            <dt className="font-semibold">Folio fiscal</dt>
            <dd className="text-xs">{uuid}</dd>
          </div>
          <div>
            <dt className="font-semibold">
              Certificados del emisor y del SAT, y fecha del timbrado
            </dt>
            <dd>
              {[stamp.noCertificadoCFDI, stamp.noCertificadoSAT, stamp.fechaTimbrado]
                .filter(Boolean)
                .join(" · ")}
            </dd>
          </div>
          {seals.map(([label, value]) => (
            <div key={label}>
              <dt className="font-semibold">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <p className="mt-4 text-center text-xs">
        Este documento es una representación impresa de un CFDI.
      </p>
    </>
  );
}
