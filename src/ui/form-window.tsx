"use client";
import { X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { leave } from "./leave-warning";
import { OutsideSheet } from "./sheet";

type Props = {
  title: string;
  /** Ya cerrada: quien la muestra deja de pintarla. */
  onClose: () => void;
  /** `close` la cierra después de guardar. */
  children: (close: () => void) => ReactNode;
};

/** Ventana, casi siempre con un formulario. Se abre al pintarla, con el foco en su primer campo. */
export function FormWindow({ title, onClose, children }: Props) {
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  useEffect(() => {
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>("input, [data-autofocus]")?.focus();
  }, [dialog]);
  const shut = () => dialog?.close();
  const close = () => leave(shut, "window");
  return (
    <dialog
      ref={setDialog}
      aria-label={title}
      className="modal text-left"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClose={onClose}
      // Escape aquí solo cierra la ventana.
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="modal-box max-w-lg p-0">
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
        <OutsideSheet>
          <div className="p-4">{children(shut)}</div>
        </OutsideSheet>
      </div>
      <div className="modal-backdrop">
        <button type="button" tabIndex={-1} onClick={close}>
          Cerrar
        </button>
      </div>
    </dialog>
  );
}
