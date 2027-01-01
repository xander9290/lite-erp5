"use client";
import { MoveRight } from "lucide-react";
import { useState } from "react";
import { Form, type Option } from "@/ui/form";
import { FormWindow } from "@/ui/form-window";
import { relocate } from "../actions";
import { relocateSchema, type RelocateValues } from "../schemas";

type Props = {
  /** De dónde salen las piezas; la cantidad es todo lo que hay. */
  from: Omit<RelocateValues, "toLocationId">;
  /** Como "A-01-03" o "Sin ubicación". */
  label: string;
  /** Las demás ubicaciones del almacén. */
  options: Option[];
};

/** Ventana para cambiar piezas de ubicación dentro del almacén. */
export function RelocateButton({ from, label, options }: Props) {
  const [open, setOpen] = useState(false);
  const title = `Mover desde ${label}`;
  return (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-xs"
        aria-label={title}
        onClick={() => setOpen(true)}
      >
        <MoveRight size={14} aria-hidden="true" />
        Mover
      </button>
      {open && (
        <FormWindow title={title} onClose={() => setOpen(false)}>
          {(close) => (
            <Form
              schema={relocateSchema}
              defaultValues={{ ...from, toLocationId: "" }}
              fields={[
                {
                  name: "toLocationId",
                  label: "A la ubicación",
                  type: "search",
                  options,
                  help: from.locationId ? "Vacía las deja sin ubicación." : undefined,
                },
                { name: "quantity", label: "Cantidad", type: "quantity" },
              ]}
              submitLabel="Mover"
              submitClean
              onSubmit={(values) => relocate(values)}
              onSaved={close}
            />
          )}
        </FormWindow>
      )}
    </>
  );
}
