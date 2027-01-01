"use client";
import { FileCheck } from "lucide-react";
import { ConfirmActions } from "@/ui/confirm-actions";
import { stampWaybill } from "../actions";

type Props = {
  tripId: string;
  replaces?: { id: string; folio: string };
  /** Si no, se timbra un traslado sin Carta Porte. */
  needed: boolean;
};

export function StampWaybill({ tripId, replaces, needed }: Props) {
  const label = replaces
    ? `Sustituir ${replaces.folio}`
    : needed
      ? "Timbrar Carta Porte"
      : "Timbrar traslado";
  return (
    <ConfirmActions
      actions={[
        {
          label,
          accept: "Sí, timbrar",
          icon: <FileCheck size={15} aria-hidden="true" />,
          run: (confirmed) => stampWaybill({ tripId, replacesId: replaces?.id ?? null, confirmed }),
        },
      ]}
    />
  );
}
