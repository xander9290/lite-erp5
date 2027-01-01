import { Ban, Download } from "lucide-react";
import Link from "next/link";
import { SALE_INVOICE_STATUSES, SaleInvoiceActions } from "@/modules/invoicing";
import { Rows } from "@/ui/document-view";
import { PrintLink } from "@/ui/print-link";
import { Sheet, SheetActions } from "@/ui/sheet";
import type { TripWaybill, tripWaybill } from "../waybill";
import { StampWaybill } from "./waybill-actions";

type Props = {
  tripId: string;
  /** Qué necesita el viaje; solo mientras no sale. */
  now?: Awaited<ReturnType<typeof tripWaybill>>;
  waybills: TripWaybill[];
  /** Con permiso de timbrarlas y cancelarlas. */
  canStamp: boolean;
  onRoute: boolean;
};

/** La Carta Porte de un viaje: qué le falta, las timbradas y lo que se puede hacer con ellas. */
export function WaybillSheet({ tripId, now, waybills, canStamp, onRoute }: Props) {
  const { needed, missing = [], origins = [], special = [] } = now ?? {};
  const live = waybills.filter((w) => w.status === "STAMPED");
  const replaced = live.find((w) => !w.replacement);
  const waiting = waybills.some((w) => w.status === "PENDING" || w.status === "CANCELLING");
  const notes = [
    special.length > 0 &&
      `Lleva material peligroso o medicamentos: ${special.join(", ")}. Su Carta Porte todavía no se timbra desde aquí, y los medicamentos la necesitan en cualquier ruta.`,
    needed &&
      origins.length > 1 &&
      `Lleva mercancía de varias sucursales: ${origins.join(", ")}. Haz un viaje por cada una.`,
    ...live.map(
      (w) =>
        (w.replacement && `${w.replacement} sustituye a ${w.folio}: falta cancelar ${w.folio}.`) ||
        (w.outdated &&
          `El viaje cambió después de timbrar ${w.folio}: ya no lo ampara y hay que sustituirla.`),
    ),
    needed && !live.length && !missing.length && !special.length && "Ya tiene todos sus datos.",
    needed === null &&
      "Falta decir en el viaje si usa carretera federal, o la configuración del vehículo, para saber si la necesita.",
    needed === false && !live.length && "No la necesita. Timbrar un traslado sin ella es opcional.",
  ].filter((n) => !!n);
  if (!notes.length && !needed && !waybills.length) return null;
  const canIssue =
    canStamp && now && needed !== null && !missing.length && !special.length && origins.length < 2;
  // Mientras falte cancelar la anterior, no se hace otra.
  const clear = !waiting && !live.some((w) => w.replacement);
  return (
    <Sheet title="Carta Porte">
      <SheetActions>
        {canIssue && clear && (
          <StampWaybill tripId={tripId} needed={!!needed} replaces={replaced} />
        )}
      </SheetActions>
      {notes.map((n) => (
        <p key={`${n}`} role="status" className="px-4 py-3 text-sm">
          {n}
        </p>
      ))}
      {missing.length > 0 && (needed || canStamp) && (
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
      {waybills.length > 0 && (
        <Rows
          rows={waybills}
          dimmed={(w) => w.status === "CANCELLED" || w.status === "REJECTED"}
          columns={[
            { label: "Folio", render: (w) => w.folio },
            {
              label: "Estado",
              render: (w) =>
                [SALE_INVOICE_STATUSES[w.status], w.test && "de prueba"].filter(Boolean).join(", "),
            },
            { label: "Folio fiscal", render: (w) => w.uuid },
            { label: "Sustituye a", render: (w) => w.replaces },
            {
              label: "Aviso",
              render: (w) => <span className="whitespace-pre-wrap">{w.message}</span>,
            },
          ]}
          action={(w) => (
            <div className="flex flex-wrap justify-end gap-1">
              {w.uuid && <PrintLink href={`/imprimir/cartas-porte/${w.id}`} name={w.folio} />}
              {[w.hasXml && "XML", w.hasReceipt && "Acuse"].map(
                (file) =>
                  file && (
                    <a
                      key={file}
                      href={`/descargar/cartas-porte/${w.id}${file === "Acuse" ? "?acuse=1" : ""}`}
                      download
                      className="btn btn-ghost btn-sm"
                    >
                      <Download size={15} aria-hidden="true" />
                      {file}
                    </a>
                  ),
              )}
              {canStamp && (
                <SaleInvoiceActions
                  id={w.id}
                  canResend={w.status === "PENDING" && !w.tooOld}
                  canDiscard={w.tooOld}
                  canSync={w.status === "CANCELLING"}
                />
              )}
              {canStamp && w.status === "STAMPED" && !onRoute && (
                <Link
                  href={`/viajes/${tripId}/carta-porte/${w.id}/cancelar`}
                  className="btn btn-ghost btn-sm"
                >
                  <Ban size={15} aria-hidden="true" />
                  Cancelar ante el SAT
                </Link>
              )}
            </div>
          )}
        />
      )}
    </Sheet>
  );
}
