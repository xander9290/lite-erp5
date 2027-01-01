import Link from "next/link";
import { notFound } from "next/navigation";
import { pageContext } from "@/core/context";
import { can } from "@/core/permissions";
import { HistoryButton } from "@/modules/admin";
import {
  Evidence,
  getTrip,
  NextStep,
  TripForm,
  UndoStart,
  UndoVisit,
} from "@/modules/distribution";
import { driverOptions, km, vehicleOptions } from "@/modules/fleet";
import { Facts, Rows } from "@/ui/document-view";
import { PrintLink } from "@/ui/print-link";
import { Related } from "@/ui/related";
import { Sheet, SheetActions } from "@/ui/sheet";
import { Steps } from "@/ui/steps";

export default async function TripPage({ params }: PageProps<"/viajes/[id]">) {
  const ctx = await pageContext("delivery.read");
  const { id } = await params;
  const trip = await getTrip(ctx, id);
  if (!trip) notFound();
  const { status, values, stops } = trip;
  const canWrite = can(ctx.permissions, "delivery.write");
  const canFleet = can(ctx.permissions, "fleet.read");
  const onRoute = status === "ON_ROUTE" && canWrite;
  const next = stops.find((s) => s.delivered === null)?.cargoId;
  return (
    <Sheet
      create={canWrite && "/viajes/nuevo"}
      trail={[{ href: "/viajes", label: "Viajes" }]}
      title={trip.folio}
      tools={can(ctx.permissions, "audit.read") && <HistoryButton entity="trip" id={id} />}
      status={
        <>
          {status === "CANCELLED" ? (
            <Steps steps={["Borrador", "Cancelado"]} current={1} cancelled />
          ) : (
            <Steps
              steps={["Borrador", "En ruta", "Terminado"]}
              current={["DRAFT", "ON_ROUTE", "DONE"].indexOf(status)}
            />
          )}
          <Related
            items={[
              canFleet && { href: `/vehiculos/${values.vehicleId}`, label: "Vehículo" },
              canFleet && { href: `/choferes/${values.driverId}`, label: "Chofer" },
            ]}
          />
        </>
      }
    >
      <SheetActions>
        {onRoute && !next && <NextStep href={`/viajes/${id}/regreso`} label="Registrar regreso" />}
        {onRoute && stops.every((s) => s.delivered === null) && <UndoStart id={id} />}
        {status !== "CANCELLED" && (
          <PrintLink href={`/imprimir/viajes/${id}`} name={`Hoja de ruta ${trip.folio}`} />
        )}
      </SheetActions>
      {status === "DRAFT" && canWrite ? (
        <TripForm
          id={id}
          values={values}
          vehicles={await vehicleOptions(ctx, values.vehicleId)}
          drivers={await driverOptions(ctx, values.driverId)}
        />
      ) : (
        <>
          <Facts
            items={[
              ["Fecha", trip.date],
              ["Vehículo", trip.vehicle],
              ["Chofer", trip.driver],
              ["Salida", trip.departed],
              ["Kilometraje de salida", km(trip.departOdometer)],
              ["Última entrega", trip.last],
              ["Regreso", trip.returned],
              ["Kilometraje de regreso", km(trip.returnOdometer)],
              ["Recorrido", trip.distance],
            ]}
            notes={values.notes}
          />
          <Rows
            rows={stops}
            columns={[
              {
                label: "Pedido o traspaso",
                render: (s) =>
                  s.href ? (
                    <Link href={s.href} className="link link-hover">
                      {s.folio}
                    </Link>
                  ) : (
                    s.folio
                  ),
              },
              { label: "Cliente o sucursal", render: (s) => s.customer },
              { label: "Entregar en", render: (s) => s.deliverTo },
              { label: "Teléfono", render: (s) => s.phone },
              {
                label: "Resultado",
                render: (s) =>
                  s.delivered !== null && (
                    <span
                      className={`badge badge-soft badge-sm ${s.delivered ? "badge-success" : "badge-error"}`}
                    >
                      {s.delivered ? "Entregado" : "No entregado"}
                    </span>
                  ),
              },
              { label: "Hora", render: (s) => s.visited },
              { label: "Recibió o motivo", render: (s) => s.detail },
              stops.some((s) => s.evidence) && {
                label: "Evidencia",
                render: (s) => s.evidence && <Evidence {...s.evidence} />,
              },
            ]}
            action={
              onRoute
                ? (s) => {
                    const href = `/viajes/${id}/pedidos/${s.cargoId}`;
                    if (s.delivered !== null) return <UndoVisit tripId={id} cargoId={s.cargoId} />;
                    if (s.cargoId === next)
                      return <NextStep size="btn-xs" href={href} label="Registrar entrega" />;
                    return (
                      <Link href={href} className="btn btn-secondary btn-xs">
                        Registrar entrega
                      </Link>
                    );
                  }
                : undefined
            }
          />
        </>
      )}
    </Sheet>
  );
}
