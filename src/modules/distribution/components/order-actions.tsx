"use client";
import { ClipboardCheck, MapPin, PackageCheck, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { readyStage, type STAGES } from "@/core/shipping";
import { ConfirmActions } from "@/ui/confirm-actions";
import { Form, type Option } from "@/ui/form";
import { SearchField } from "@/ui/search-field";
import {
  checkOrder,
  deliverOrder,
  pickFrom,
  pickOrder,
  undoCheck,
  undoDelivery,
  undoPick,
} from "../actions";
import { deliverySchema, pickSchema } from "../schemas";

type Stage = Exclude<keyof typeof STAGES, "ON_ROUTE">;

const FORWARD = {
  TO_PICK: {
    label: "Marcar surtido",
    icon: <PackageCheck size={15} aria-hidden="true" />,
    run: pickOrder,
  },
  PICKED: {
    label: "Marcar revisado",
    icon: <ClipboardCheck size={15} aria-hidden="true" />,
    run: checkOrder,
  },
};
const UNDO = {
  PICKED: { label: "Deshacer surtido", run: undoPick },
  CHECKED: { label: "Deshacer revisión", run: undoCheck },
  DELIVERED: { label: "Deshacer entrega", run: undoDelivery },
};

export function OrderActions({
  id,
  stage,
  pickSteps,
  usesLocations,
}: {
  id: string;
  stage: Stage;
  pickSteps: number | null;
  /** Permite corregir de dónde se tomó lo surtido. */
  usesLocations: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const before = useRef(stage);
  // Al cambiar de etapa, el foco queda en lo que sigue.
  useEffect(() => {
    if (before.current !== stage && stage !== "DELIVERED")
      box.current?.querySelector<HTMLElement>("a, button")?.focus();
    before.current = stage;
  }, [stage]);
  const ready = stage === readyStage(pickSteps);
  const forward = !ready && (stage === "TO_PICK" || stage === "PICKED") && FORWARD[stage];
  const undo = stage !== "TO_PICK" && UNDO[stage];
  return (
    <div ref={box} className="contents">
      {ready && (
        <Link href={`/pedidos/${id}/entrega`} className="btn btn-primary btn-sm">
          {stage === "TO_PICK" ? "Surtir y entregar" : "Entregar"}
        </Link>
      )}
      <ConfirmActions
        // Otra etapa, otros botones: sin avisos de la anterior.
        key={stage}
        actions={[
          ...(forward
            ? [{ ...forward, accept: forward.label, run: () => forward.run({ id }) }]
            : []),
          ...(undo
            ? [
                {
                  label: undo.label,
                  accept: "Sí, deshacer",
                  danger: true,
                  icon: <Undo2 size={15} aria-hidden="true" />,
                  run: (confirmed: boolean) => undo.run({ id, confirmed }),
                },
              ]
            : []),
        ]}
      />
      {stage === "TO_PICK" && usesLocations && (
        <Link href={`/pedidos/${id}/surtir`} className="btn btn-ghost btn-sm">
          <MapPin size={15} aria-hidden="true" />
          Surtir de otra ubicación
        </Link>
      )}
    </div>
  );
}

export function DeliveryForm({ id, customer }: { id: string; customer: string }) {
  return (
    <Form
      schema={deliverySchema}
      submitClean
      defaultValues={{ receivedBy: "", deliveryNotes: "" }}
      fields={[
        { name: "receivedBy", label: "Recibió", help: `Quien recibió por ${customer}.` },
        { name: "deliveryNotes", label: "Notas", help: "Opcional" },
      ]}
      submitLabel="Registrar entrega"
      onSubmit={(values) => deliverOrder({ id, values })}
      successHref={`/pedidos/${id}`}
    />
  );
}

type PickFormProps = {
  id: string;
  /** Surtir y entregar es un solo paso: también se anota quién recibió. */
  deliver: boolean;
  customer: string;
  locations: Option[];
  /** Lo que propone el sistema. */
  lines: {
    id: string;
    name: string;
    lotCode: string | null;
    decimals: boolean;
    locationId: string;
    amount: string;
  }[];
};

/** Para corregir de dónde se tomó cada producto al surtir. */
export function PickForm({ id, deliver, customer, locations, lines }: PickFormProps) {
  const products = new Map(
    lines.map((l) => [l.id, [l.name, l.lotCode].filter(Boolean).join(" · ")]),
  );
  return (
    <Form
      schema={pickSchema}
      submitClean
      defaultValues={{
        deliver,
        receivedBy: "",
        deliveryNotes: "",
        places: lines.map((l) => ({
          saleLineId: l.id,
          locationId: l.locationId,
          quantity: l.amount,
        })),
      }}
      fields={[
        ...(deliver
          ? [
              {
                name: "receivedBy" as const,
                label: "Recibió",
                help: `Quien recibió por ${customer}.`,
              },
              { name: "deliveryNotes" as const, label: "Notas", help: "Opcional" },
            ]
          : []),
        {
          name: "places",
          label: "De dónde se tomó",
          type: "lines",
          emptyRow: { saleLineId: "", locationId: "", quantity: "" },
          columns: [
            {
              name: "saleLineId",
              label: "Producto",
              width: "min-w-56",
              options: [...products].map(([value, label]) => ({ value, label })),
            },
            {
              name: "locationId",
              label: "Ubicación",
              width: "min-w-40",
              render: (row, form) => (
                <SearchField
                  form={form}
                  name={`places.${row}.locationId`}
                  options={locations}
                  accessibleLabel={`Ubicación, fila ${row + 1}`}
                  invalid={false}
                />
              ),
            },
            {
              name: "quantity",
              label: "Cantidad",
              type: "quantity",
              places: (row, form) =>
                lines.find((l) => l.id === form.getValues(`places.${row}.saleLineId`))?.decimals ===
                false
                  ? 0
                  : 4,
            },
          ],
          help: "Vacía es sin ubicación. Si tomaste un producto de varias, agrega una línea por cada una.",
        },
      ]}
      submitLabel={deliver ? "Surtir y entregar" : "Marcar surtido"}
      onSubmit={(values) => pickFrom({ id, values })}
      successHref={`/pedidos/${id}`}
    />
  );
}
