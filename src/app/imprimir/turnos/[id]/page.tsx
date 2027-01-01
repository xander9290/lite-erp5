import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getShift } from "@/modules/pos";
import { PrintDocument } from "@/ui/print-document";

export default async function PrintShiftPage({ params }: PageProps<"/imprimir/turnos/[id]">) {
  const ctx = await pageContext("pos.use");
  const shift = await getShift(ctx, (await params).id);
  if (!shift?.closedAt || shift.lacksReason) notFound();
  const moves = shift.moves.filter((m) => !m.cancelled);
  return (
    <PrintDocument
      company={ctx.company}
      title="Corte de caja"
      folio={shift.folio}
      date={shift.closedAt}
      facts={[
        ["Caja", shift.register],
        ["Sucursal", shift.branch],
        ["Cajero", shift.cashier],
        ["Cerró", shift.closedBy],
        ["Abierto", shift.openedAt],
        ["Motivo de la diferencia", shift.differenceReason],
      ]}
      columns={["Concepto", "Importe"]}
      rows={shift.summary!.map((s) => [s.name, s.amount])}
      totals={[]}
    >
      {shift.others.length > 0 && (
        <table className="mt-6 table break-inside-avoid table-sm">
          <thead>
            <tr>
              <th>Otras formas de pago</th>
              <th className="text-right">Importe</th>
            </tr>
          </thead>
          <tbody>
            {shift.others.map((o) => (
              <tr key={o.name}>
                <td>{o.name}</td>
                <td className="text-right tabular-nums">{o.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {shift.waiters.length > 0 && (
        <table className="mt-6 table break-inside-avoid table-sm">
          <thead>
            <tr>
              <th>Propinas</th>
              <th className="text-right">Importe</th>
              <th className="text-right">Entregado</th>
              <th className="text-right">Por entregar</th>
            </tr>
          </thead>
          <tbody>
            {shift.waiters.map((w) => (
              <tr key={w.id}>
                <td>{w.name}</td>
                {[w.total, w.paid, w.left].map((amount, i) => (
                  <td key={i} className="text-right tabular-nums">
                    {amount}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {moves.length > 0 && (
        <table className="mt-6 table table-sm">
          <thead>
            <tr>
              <th>Entradas y retiros</th>
              <th>Motivo</th>
              <th>Registró</th>
              <th className="text-right">Importe</th>
            </tr>
          </thead>
          <tbody>
            {moves.map((m) => (
              <tr key={m.id} className="break-inside-avoid">
                <td>
                  {m.type}, {m.at}
                </td>
                <td>{m.reason}</td>
                <td>{m.by}</td>
                <td className="text-right tabular-nums">{m.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="mt-20 grid break-inside-avoid grid-cols-2 gap-8 text-center">
        {["Cajero", "Recibió"].map((who) => (
          <div key={who} className="border-t pt-2">
            <p>{who}</p>
            <p className="text-xs opacity-70">Nombre y firma</p>
          </div>
        ))}
      </div>
    </PrintDocument>
  );
}
