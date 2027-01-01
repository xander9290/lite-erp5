import { MapPin, Phone } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { Evidence, getTrip, NextStep, UndoVisit } from "@/modules/distribution";
import { km } from "@/modules/fleet";
import { Screen } from "../screen";

export default async function MyTripPage({ params }: PageProps<"/mis-viajes/[id]">) {
  const ctx = await pageContext("delivery.drive");
  const { id } = await params;
  const trip = await getTrip(ctx, id, true);
  if (!trip) notFound();
  const { status, stops } = trip;
  const onRoute = status === "ON_ROUTE";
  const next = stops.find((s) => s.delivered === null)?.cargoId;
  return (
    <Screen title={trip.folio} back={{ href: "/mis-viajes", label: "Mis viajes" }}>
      <section className="surface flex flex-col gap-1 p-4">
        <p className="font-semibold">{trip.vehicle}</p>
        <p>
          {status === "CANCELLED"
            ? "Cancelado"
            : trip.departed
              ? `Salió: ${trip.departed} · ${km(trip.departOdometer)}`
              : `Para salir el ${trip.date}`}
        </p>
        {trip.returned && (
          <p>
            Regresó: {trip.returned} · {km(trip.returnOdometer)}
          </p>
        )}
        {trip.values.notes && <p className="whitespace-pre-wrap">{trip.values.notes}</p>}
      </section>
      {status === "DRAFT" && (
        <NextStep size="btn-block" href={`/mis-viajes/${id}/salida`} label="Registrar salida" />
      )}
      {onRoute && !next && (
        <NextStep size="btn-block" href={`/mis-viajes/${id}/regreso`} label="Registrar regreso" />
      )}
      <ol className="flex flex-col gap-3">
        {stops.map((s, i) => {
          const href = `/mis-viajes/${id}/pedidos/${s.cargoId}`;
          return (
            <li key={s.cargoId} className="surface flex flex-col gap-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold">
                  {i + 1}. {s.customer}
                </h2>
                {s.delivered !== null && (
                  <span
                    className={`badge shrink-0 badge-soft ${s.delivered ? "badge-success" : "badge-error"}`}
                  >
                    {s.delivered ? "Entregado" : "No entregado"}
                  </span>
                )}
              </div>
              <p className="text-sm opacity-70">
                {s.isTransfer && "Traspaso "}
                {s.folio}
              </p>
              {s.delivered !== null ? (
                <>
                  <p>{[s.detail, s.visited].filter(Boolean).join(" · ")}</p>
                  {s.evidence && <Evidence {...s.evidence} />}
                  {onRoute && (
                    <div className="flex flex-wrap justify-end">
                      <UndoVisit size="btn-sm" tripId={id} cargoId={s.cargoId} />
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p>{s.deliverTo}</p>
                  {s.notes && <p className="whitespace-pre-wrap italic">{s.notes}</p>}
                  <ul className="list-inside list-disc">
                    {s.goods.map((g) => (
                      <li key={g.id}>
                        {g.quantity} · {g.name}
                        {g.lotCode && ` · ${g.lotCode}`}
                      </li>
                    ))}
                  </ul>
                  {s.owed && <p className="font-semibold">Por cobrar: {s.owed}</p>}
                  <div className="flex flex-wrap gap-2">
                    {s.tel && (
                      <a
                        href={`tel:${s.tel}`}
                        className="btn flex-1 btn-secondary"
                        aria-label={`Llamar: ${s.phone}`}
                      >
                        <Phone size={16} aria-hidden="true" />
                        Llamar
                      </a>
                    )}
                    {s.deliverTo && (
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.deliverTo)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="btn flex-1 btn-secondary"
                      >
                        <MapPin size={16} aria-hidden="true" />
                        Ver mapa
                      </a>
                    )}
                  </div>
                  {onRoute &&
                    (s.cargoId === next ? (
                      <NextStep size="btn-block" href={href} label="Registrar entrega" />
                    ) : (
                      <Link href={href} className="btn btn-block btn-secondary">
                        Registrar entrega
                      </Link>
                    ))}
                </>
              )}
            </li>
          );
        })}
      </ol>
    </Screen>
  );
}
