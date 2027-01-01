import { pageContext } from "@/core/context";
import { DiscardJob, listWaiting } from "@/modules/devices";
import { AutoRefresh } from "@/ui/auto-refresh";
import { Rows } from "@/ui/document-view";
import { Sheet } from "@/ui/sheet";

export default async function WaitingPrintsPage() {
  const ctx = await pageContext("pos.order");
  const rows = await listWaiting(ctx);
  return (
    <Sheet title="Sin imprimir">
      <AutoRefresh seconds={5} />
      <p className="p-4 text-sm">
        {rows.length
          ? "Saldrán solas en cuanto responda la impresora. Lo que ya no haga falta, descártalo."
          : "No hay nada en espera."}
      </p>
      {rows.length > 0 && (
        <Rows
          rows={rows}
          columns={[
            { label: "Hora", render: (j) => j.at },
            { label: "Documento", render: (j) => j.title },
            { label: "Impresora", render: (j) => j.device },
            { label: "Qué pasa", render: (j) => j.problem },
          ]}
          action={(j) => <DiscardJob id={j.id} />}
        />
      )}
    </Sheet>
  );
}
