"use client";
import { Ban, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import type { UseFormReturn } from "react-hook-form";
import { FEDERAL_ROADS, needsWaybill } from "@/core/fleet";
import { ConfirmActions } from "@/ui/confirm-actions";
import { Form, type Option } from "@/ui/form";
import {
  cancelTrip,
  findOrders,
  finishTrip,
  registerVisit,
  saveTrip,
  startTrip,
  undoStart,
  undoVisit,
} from "../actions";
import {
  odometerSchema,
  tripSchema,
  visitSchema,
  type TripValues,
  type VisitValues,
} from "../schemas";
import { EvidenceFields } from "./evidence-fields";

type NextStepProps = { href: string; label: string; size?: "btn-xs" | "btn-sm" | "btn-block" };

/** Lo que sigue en el viaje: recibe el foco al abrir la pantalla. */
export function NextStep({ href, label, size = "btn-sm" }: NextStepProps) {
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => link.current?.focus(), [href]);
  return (
    <Link ref={link} href={href} className={`btn btn-primary ${size}`}>
      {label}
    </Link>
  );
}

type TripFormProps = {
  id?: string;
  values: TripValues;
  /** Con su chofer habitual y su configuración del SAT. */
  vehicles: (Option & { driverId: string | null; satConfig: string | null })[];
  drivers: Option[];
};

const WAYBILL = {
  true: "Este viaje necesita Carta Porte.",
  false: "Este viaje no necesita Carta Porte, salvo que lleve medicamentos.",
  null: "Del origen a la última entrega. Dice si el viaje necesita Carta Porte.",
};

export function TripForm({ id, values, vehicles, drivers }: TripFormProps) {
  return (
    <Form
      schema={tripSchema}
      defaultValues={values}
      fields={[
        {
          name: "vehicleId",
          label: "Vehículo",
          type: "search",
          options: vehicles,
          onChoose: (value, form) => {
            const usual = vehicles.find((v) => v.value === value)?.driverId;
            if (usual && drivers.some((d) => d.value === usual))
              form.setValue("driverId", usual, { shouldDirty: true });
          },
        },
        { name: "driverId", label: "Chofer", type: "search", options: drivers },
        { name: "date", label: "Fecha", section: "Salida", type: "date" },
        { name: "departTime", label: "Hora de salida", help: "Estimada, como 8:30." },
        {
          name: "federalRoad",
          label: "Carretera federal",
          type: "select",
          options: Object.entries(FEDERAL_ROADS).map(([value, label]) => ({ value, label })),
          help: (form) => {
            const [road, vehicleId] = form.watch(["federalRoad", "vehicleId"]);
            const vehicle = vehicles.find((v) => v.value === vehicleId);
            const needed = needsWaybill(road, vehicle?.satConfig);
            if (needed === null && road && vehicle)
              return "Falta la configuración del vehículo para saber si necesita Carta Porte.";
            return WAYBILL[`${needed}`];
          },
        },
        {
          name: "stops",
          label: "Entregas",
          type: "lines",
          ordered: true,
          emptyRow: { cargoId: "", cargoLabel: "", km: "", arrivalTime: "" },
          help: "Los kilómetros son desde la parada anterior. Una llegada con hora menor que la anterior es del día siguiente.",
          columns: [
            {
              name: "cargoId",
              label: "Pedido listo o traspaso en tránsito, en orden de entrega",
              width: "min-w-64",
              search: { find: (q) => findOrders(q, id), labelName: "cargoLabel" },
            },
            { name: "km", label: "Kilómetros", type: "quantity", places: 2 },
            { name: "arrivalTime", label: "Llegada estimada" },
          ],
        },
        { name: "notes", label: "Notas", type: "textarea", tab: true },
      ]}
      onSubmit={(values) => saveTrip({ id: id ?? null, values })}
      successHref={id ? undefined : (savedId) => `/viajes/${savedId}`}
      actions={
        id
          ? (isDirty) => (
              <>
                <NextStep href={`/viajes/${id}/salida`} label="Registrar salida" />
                <ConfirmActions
                  disabled={isDirty}
                  title={isDirty ? "Guarda o descarta los cambios primero" : undefined}
                  actions={[
                    {
                      label: "Cancelar viaje",
                      accept: "Sí, cancelar viaje",
                      danger: true,
                      icon: <Ban size={15} aria-hidden="true" />,
                      run: (confirmed) => cancelTrip({ id, confirmed }),
                    },
                  ]}
                />
              </>
            )
          : undefined
      }
    />
  );
}

type OdometerFormProps = {
  id: string;
  /** Kilometraje de salida; sin él, es la salida lo que se registra. */
  departed?: string;
  odometer: string;
  /** En la pantalla del chofer. */
  mine?: boolean;
  /** Necesita Carta Porte y no la tiene: la oficina puede sacarlo diciendo por qué. */
  withoutWaybill?: boolean;
};

const tripHref = (id: string, mine?: boolean) => `${mine ? "/mis-viajes" : "/viajes"}/${id}`;

export function OdometerForm({ id, departed, odometer, mine, withoutWaybill }: OdometerFormProps) {
  return (
    <Form
      schema={odometerSchema}
      submitClean
      defaultValues={{ odometer, reason: "" }}
      fields={[
        {
          name: "odometer",
          label: "Kilometraje",
          type: "integer",
          help: departed ? `Salió con ${departed}.` : "El que marca el vehículo al salir.",
        },
        ...(withoutWaybill
          ? [
              {
                name: "reason" as const,
                label: "Por qué sale sin Carta Porte",
                help: "La necesita y no tiene una vigente. Queda en el historial.",
              },
            ]
          : []),
      ]}
      submitLabel={departed ? "Registrar regreso" : "Registrar salida"}
      onSubmit={(values, confirmed) =>
        departed ? finishTrip({ id, values }) : startTrip({ id, values, confirmed })
      }
      successHref={tripHref(id, mine)}
    />
  );
}

export function UndoStart({ id }: { id: string }) {
  return (
    <ConfirmActions
      actions={[
        {
          label: "Deshacer salida",
          accept: "Sí, deshacer",
          danger: true,
          icon: <Undo2 size={15} aria-hidden="true" />,
          run: (confirmed) => undoStart({ id, confirmed }),
        },
      ]}
    />
  );
}

type UndoVisitProps = { tripId: string; cargoId: string; size?: "btn-xs" | "btn-sm" };

export function UndoVisit({ tripId, cargoId, size = "btn-xs" }: UndoVisitProps) {
  return (
    <ConfirmActions
      size={size}
      actions={[
        {
          label: "Deshacer",
          accept: "Sí, deshacer",
          danger: true,
          run: (confirmed) => undoVisit({ tripId, cargoId, confirmed }),
        },
      ]}
    />
  );
}

type VisitFormProps = {
  tripId: string;
  cargoId: string;
  customer: string;
  /** Va a otra sucursal, que lo recibe aparte. */
  isTransfer: boolean;
  /** En la pantalla del chofer, que captura además ubicación, foto y firma. */
  mine?: boolean;
  /** Si hay dónde guardar fotos y firmas. */
  images?: boolean;
};

export function VisitForm({
  tripId,
  cargoId,
  customer,
  isTransfer,
  mine,
  images = false,
}: VisitFormProps) {
  return (
    <Form
      schema={visitSchema}
      submitClean
      defaultValues={{
        result: "DELIVERED" as const,
        receivedBy: "",
        reason: "",
        deliveryNotes: "",
        photo: "",
        signature: "",
        location: null,
      }}
      fields={[
        {
          name: "result",
          label: "Qué pasó",
          type: "select",
          options: [
            { value: "DELIVERED", label: "Entregado" },
            { value: "FAILED", label: "No entregado" },
          ],
          help: isTransfer
            ? "La mercancía entra a la sucursal cuando ahí la cuenten y la reciban."
            : `Si rechazó solo una parte, regístralo como entregado y ${mine ? "anota qué regresa" : "haz la devolución en la venta"}.`,
        },
        {
          name: "receivedBy",
          label: "Recibió",
          when: (form) => form.watch("result") === "DELIVERED",
          help: isTransfer ? `Quien recibió en ${customer}.` : `Quien recibió por ${customer}.`,
        },
        {
          name: "deliveryNotes",
          label: "Notas",
          when: (form) => form.watch("result") === "DELIVERED",
          help: "Opcional",
        },
        {
          name: "reason",
          label: "Motivo",
          when: (form) => form.watch("result") === "FAILED",
          help: isTransfer
            ? "El traspaso sigue en tránsito, para otro viaje."
            : "El pedido vuelve a quedar listo, para otro viaje.",
        },
        ...(mine
          ? [
              {
                name: "photo" as const,
                label: "Evidencia",
                type: "custom" as const,
                render: (form: UseFormReturn<VisitValues>) => (
                  <EvidenceFields form={form} images={images} />
                ),
              },
            ]
          : []),
      ]}
      submitLabel="Registrar"
      onSubmit={(values) => registerVisit({ tripId, cargoId, values })}
      successHref={tripHref(tripId, mine)}
    />
  );
}
