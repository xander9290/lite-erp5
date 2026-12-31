"use client";
import { PackageCheck, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import type { STAGES } from "@/core/shipping";
import { ConfirmActions } from "@/ui/confirm-actions";
import { Form } from "@/ui/form";
import { deliverOrder, pickOrder, undoDelivery, undoPick } from "../actions";
import { deliverySchema } from "../schemas";

export function OrderActions({
  id,
  stage,
}: {
  id: string;
  stage: Exclude<keyof typeof STAGES, "ON_ROUTE">;
}) {
  const undo = stage === "PICKED" ? undoPick : undoDelivery;
  const deliver = useRef<HTMLAnchorElement>(null);
  const before = useRef(stage);
  // Al cambiar de etapa, el foco queda en lo que sigue.
  useEffect(() => {
    if (before.current !== stage) deliver.current?.focus();
    before.current = stage;
  }, [stage]);
  return (
    <>
      {stage === "PICKED" && (
        <Link ref={deliver} href={`/pedidos/${id}/entrega`} className="btn btn-primary btn-sm">
          Entregar
        </Link>
      )}
      <ConfirmActions
        // Otra etapa, otros botones: sin avisos de la anterior.
        key={stage}
        actions={[
          stage === "TO_PICK"
            ? {
                label: "Marcar surtido",
                accept: "Marcar surtido",
                icon: <PackageCheck size={15} aria-hidden="true" />,
                run: () => pickOrder({ id }),
              }
            : {
                label: stage === "PICKED" ? "Deshacer surtido" : "Deshacer entrega",
                accept: "Sí, deshacer",
                danger: true,
                icon: <Undo2 size={15} aria-hidden="true" />,
                run: (confirmed) => undo({ id, confirmed }),
              },
        ]}
      />
    </>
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
