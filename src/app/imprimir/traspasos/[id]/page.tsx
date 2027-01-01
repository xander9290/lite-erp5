import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getDocument, STATUSES } from "@/modules/inventory";
import { PrintDocument } from "@/ui/print-document";

const SIGNATURES = ["Entregó", "Transportó", "Recibió"];

export default async function PrintTransferPage({ params }: PageProps<"/imprimir/traspasos/[id]">) {
  const ctx = await pageContext("stock.read");
  const document = await getDocument(ctx, (await params).id);
  if (document?.values.type !== "TRANSFER") notFound();
  const { status, values, units } = document;
  const hasLots = values.lines.some((l) => l.lotCode);
  /** Renglón para anotar a mano lo que llegó. */
  const isSent = status === "SENT";
  return (
    <PrintDocument
      company={ctx.company}
      title="Traspaso"
      folio={document.folio}
      date={document.sentAt ?? ""}
      alert={(status === "DRAFT" || status === "CANCELLED") && STATUSES[status]}
      facts={[
        ["Sale de", document.from],
        ["Entra a", document.to],
        ["Viaje", document.trip?.folio],
        ["Transporta", document.trip?.carrier],
        ["Recibido", document.receivedAt],
      ]}
      columns={[
        "Producto",
        ...(hasLots ? ["Lote o serie"] : []),
        "Enviado",
        ...(isSent ? ["Recibido"] : []),
      ]}
      rows={values.lines.map((l) => [
        l.productLabel,
        ...(hasLots ? [l.lotCode] : []),
        `${l.quantity} ${units[l.productId]}`,
        ...(isSent ? [<div key="recibido" className="mt-4 ml-auto w-24 border-b" />] : []),
      ])}
      totals={[]}
      notes={values.reason}
    >
      <div className="mt-20 grid break-inside-avoid grid-cols-3 gap-8 text-center">
        {SIGNATURES.map((who) => (
          <div key={who} className="border-t pt-2">
            <p>{who}</p>
            <p className="text-xs opacity-70">Nombre, firma y fecha</p>
          </div>
        ))}
      </div>
    </PrintDocument>
  );
}
