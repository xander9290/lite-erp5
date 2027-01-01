import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { getTrip } from "@/modules/distribution";
import { PrintDocument } from "@/ui/print-document";

export default async function PrintTripPage({ params }: PageProps<"/imprimir/viajes/[id]">) {
  const ctx = await pageContext("delivery.read");
  const trip = await getTrip(ctx, (await params).id);
  if (!trip) notFound();
  return (
    <PrintDocument
      company={trip.company}
      title="Hoja de ruta"
      folio={trip.folio}
      date={trip.date}
      alert={trip.status === "CANCELLED" && "Cancelado"}
      facts={[
        ["Chofer", trip.driver],
        ["Vehículo", trip.vehicle],
        ["Salida", trip.departed],
      ]}
      columns={["Entrega", "Mercancía", "Por cobrar", "Recibió"]}
      rows={trip.stops.map((s, i) => [
        <>
          <p className="font-semibold">
            {i + 1}. {s.customer} · {s.isTransfer && "Traspaso "}
            {s.folio}
          </p>
          <p>{s.deliverTo}</p>
          {s.phone && <p>Tel. {s.phone}</p>}
          {s.notes && <p className="whitespace-pre-wrap italic">{s.notes}</p>}
        </>,
        s.goods.map((g) => (
          <p key={g.id}>
            {g.quantity} · {g.name}
            {g.lotCode && ` · ${g.lotCode}`}
          </p>
        )),
        s.owed,
        // Renglón para nombre y firma.
        (s.delivered === false ? `No entregado: ${s.detail}` : s.detail) || (
          <div className="mt-8 w-36 border-b border-base-content" />
        ),
      ])}
      totals={[]}
      notes={trip.values.notes}
    />
  );
}
