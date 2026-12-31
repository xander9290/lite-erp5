"use client";
import { ArrowRight, History, X } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { findHistory } from "../actions";
import type { RecordHistory } from "../queries";

type Props = {
  /** El nombre con el que `audit` lo registra. */
  entity: string;
  id: string;
};

/** Quién creó y cambió un registro, y qué cambió. Se consulta al abrirlo. */
export function HistoryButton({ entity, id }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [entries, setEntries] = useState<RecordHistory>();
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();
  const close = () => dialog.current?.close();
  const open = () => {
    dialog.current?.showModal();
    start(async () => {
      try {
        setEntries(await findHistory(entity, id));
        setFailed(false);
      } catch {
        setFailed(true);
      }
    });
  };
  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm" onClick={open}>
        <History size={15} aria-hidden="true" />
        Historial
      </button>
      <dialog ref={dialog} aria-label="Historial" className="modal">
        <div className="modal-box max-w-xl p-0">
          <header className="flex items-center gap-2 border-b border-base-300 px-4 py-3">
            <h2 className="mr-auto font-semibold">Historial</h2>
            <button
              type="button"
              aria-label="Cerrar"
              className="btn btn-square btn-ghost btn-sm"
              onClick={close}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </header>
          {failed ? (
            <p role="alert" className="p-4 text-sm text-error">
              No se pudo consultar. Cierra e inténtalo de nuevo.
            </p>
          ) : entries?.length ? (
            <ol className={`divide-y divide-base-300 text-sm ${pending ? "opacity-60" : ""}`}>
              {entries.map((e) => (
                <li key={e.id} className="px-4 py-3">
                  <p>
                    <span className="font-semibold">{e.user}</span> · {e.did}
                    <time className="float-right text-xs opacity-70">{e.date}</time>
                  </p>
                  {e.changes.length > 0 && (
                    <ul className="mt-1 space-y-0.5 text-xs">
                      {e.changes.map((c) => (
                        <li key={c.label} className="break-words">
                          <span className="opacity-70">{c.label}</span>
                          {c.to !== undefined && ": "}
                          {c.from !== undefined && (
                            <>
                              <span className="line-through opacity-60">{c.from}</span>
                              <ArrowRight size={12} aria-label="a" className="mx-1 inline" />
                            </>
                          )}
                          {c.to}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p role="status" className="p-4 text-sm">
              {pending || !entries ? "Consultando…" : "Aún no hay cambios registrados."}
            </p>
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
