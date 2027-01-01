import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { STAGES } from "@/core/shipping";
import { HistoryButton } from "@/modules/admin";
import { Evidence, getOrder, NextStep, OrderActions } from "@/modules/distribution";
import { Facts, Rows } from "@/ui/document-view";
import { PrintLink } from "@/ui/print-link";
import { Related } from "@/ui/related";
import { Sheet, SheetActions } from "@/ui/sheet";
import { Steps } from "@/ui/steps";

export default async function OrderPage({ params }: PageProps<"/pedidos/[id]">) {
  const ctx = await pageContext("delivery.read");
  const { id } = await params;
  const order = await getOrder(ctx, id);
  if (!order) notFound();
  const { stage } = order;
  const canWrite = can(ctx.permissions, "delivery.write");
  const trip = order.trips.at(-1);
  const { pickSteps } = order;
  const steps = (["TO_PICK", "PICKED", "CHECKED", "ON_ROUTE", "DELIVERED"] as const).filter(
    (s) =>
      ({
        PICKED: pickSteps !== 2,
        CHECKED: pickSteps === 4,
        // Lo que recoge el cliente, o se entregó sin viaje, no pasa por la ruta.
        ON_ROUTE: order.logistic && (trip || stage !== "DELIVERED"),
        TO_PICK: true,
        DELIVERED: true,
      })[s],
  );
  return (
    <Sheet
      trail={[{ href: "/pedidos", label: "Pedidos" }]}
      title={order.folio}
      status={
        <>
          {order.needsPicking ? (
            <Steps steps={steps.map((s) => STAGES[s])} current={steps.indexOf(stage)} />
          ) : (
            <Steps steps={["Entregado"]} current={0} />
          )}
          <Related
            items={[
              ...order.trips.map((t) => ({ href: `/viajes/${t.id}`, label: `Viaje ${t.folio}` })),
              can(ctx.permissions, "sale.read") && { href: `/ventas/${id}`, label: "Venta" },
            ]}
          />
        </>
      }
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="sale" id={id} />}
    >
      <SheetActions>
        {canWrite && order.needsPicking && stage !== "ON_ROUTE" && (
          <OrderActions
            id={id}
            stage={stage}
            pickSteps={pickSteps}
            usesLocations={order.usesLocations}
          />
        )}
        {canWrite && stage === "ON_ROUTE" && trip && (
          <NextStep href={`/viajes/${trip.id}/pedidos/${id}`} label="Registrar entrega" />
        )}
        <PrintLink href={`/imprimir/pedidos/${id}`} name={`Surtido ${order.folio}`} />
      </SheetActions>
      <Facts
        items={[
          ["Cliente", order.customer],
          ["Fecha", order.date],
          ["Almacén", order.warehouse],
          ["Distribución", order.shipping],
          ["Entregar en", order.deliverTo],
          ["Surtido", order.picked],
          ["Revisado", order.checked],
          ...order.trips
            .filter((t) => t.failed)
            .map((t): [string, string] => [
              `No entregado, viaje ${t.folio}`,
              t.failed!.filter(Boolean).join(" · "),
            ]),
          ["Entregado", order.delivered],
          ["Recibió", order.receivedBy],
          ["Notas de la entrega", order.deliveryNotes],
          ...order.trips.map((t): [string, ReactNode] => [
            `Evidencia, viaje ${t.folio}`,
            t.evidence && <Evidence {...t.evidence} />,
          ]),
        ]}
        notes={order.notes}
      />
      <Rows
        rows={order.lines}
        columns={[
          { label: "Producto", render: (l) => `${l.name} · ${l.sku}` },
          order.usesLocations && {
            label: "Ubicación",
            render: (l) => l.location || <span className="opacity-70">Sin ubicación</span>,
          },
          order.lines.some((l) => l.lotCode) && {
            label: "Lote o serie",
            render: (l) => l.lotCode,
          },
          { label: "Cantidad", render: (l) => l.quantity, numeric: true },
        ]}
      />
    </Sheet>
  );
}
