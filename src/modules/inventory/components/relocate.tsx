"use client";
import { MoveRight, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Form, type Option } from "@/ui/form";
import { leave } from "@/ui/leave-warning";
import { OutsideSheet } from "@/ui/sheet";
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
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  // Ya con el formulario, para dejar el foco en su primer campo y no en Cerrar.
  useEffect(() => {
    if (!open) return;
    dialog.current?.showModal();
    dialog.current?.querySelector("input")?.focus();
  }, [open]);
  const close = () => leave(() => dialog.current?.close(), "window");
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
      <dialog
        ref={dialog}
        aria-label={title}
        className="modal text-left"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClose={() => setOpen(false)}
      >
        <div className="modal-box max-w-md p-0">
          <header className="flex items-center border-b border-base-300 px-4 py-3">
            <h2 className="mr-auto font-semibold">{title}</h2>
            <button
              type="button"
              aria-label="Cerrar"
              className="btn btn-square btn-ghost btn-sm"
              onClick={close}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </header>
          {open && (
            <OutsideSheet>
              <div className="p-4">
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
                  onSaved={() => dialog.current?.close()}
                />
              </div>
            </OutsideSheet>
          )}
        </div>
        <div className="modal-backdrop">
          <button type="button" tabIndex={-1} onClick={close}>
            Cerrar
          </button>
        </div>
      </dialog>
    </>
  );
}
