"use client";
import { CircleHelp, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** Dónde está el formulario: en la página o en una ventana sobre ella. */
type Place = "page" | "window";

const TEXTS = {
  page: {
    message: "Tienes cambios que aún no se han guardado. Si sales ahora, se perderán.",
    accept: "Salir sin guardar",
  },
  window: {
    message: "Los cambios de este formulario se perderán si lo cierras.",
    accept: "Cerrar sin guardar",
  },
};

const asking: Partial<Record<Place, (go: () => void) => void>> = {};

/** Ejecuta `go`; si hay cambios sin guardar, pregunta antes. */
export function leave(go: () => void, place: Place = "page") {
  const ask = asking[place];
  if (ask) ask(go);
  else go();
}

type NavigateEvent = Event & { navigationType: string; destination: { key: string } };
type Navigation = EventTarget & { traverseTo: (key: string) => void };

/** Mientras está montado, pregunta antes de abandonar el formulario. */
export function LeaveWarning({ place = "page" }: { place?: Place }) {
  const router = useRouter();
  const [go, setGo] = useState<{ run: () => void }>();
  const accepted = useRef(false);
  useEffect(() => {
    const ask = (run: () => void) => setGo({ run });
    asking[place] = ask;
    // Cerrar, recargar o salir del sitio: ahí el aviso lo pone el navegador.
    const unload = (e: BeforeUnloadEvent) => {
      if (!accepted.current) e.preventDefault();
    };
    // Enlaces dentro de la aplicación, antes de que Next los siga.
    const click = (e: MouseEvent) => {
      const link = (e.target as Element).closest?.("a");
      if (!link?.href || link.target === "_blank") return;
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const to = new URL(link.href);
      // En la misma ruta, como al paginar una lista, el formulario no se pierde.
      if (to.origin !== location.origin || to.pathname === location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      ask(() => router.push(to.pathname + to.search + to.hash));
    };
    // Atrás y adelante, en los navegadores que permiten detenerlos.
    const { navigation } = window as unknown as { navigation?: Navigation };
    const navigate = (event: Event) => {
      const e = event as NavigateEvent;
      if (accepted.current || e.navigationType !== "traverse" || !e.cancelable) return;
      e.preventDefault();
      const { key } = e.destination;
      ask(() => navigation!.traverseTo(key));
    };
    window.addEventListener("beforeunload", unload);
    if (place === "page") {
      document.addEventListener("click", click, true);
      navigation?.addEventListener("navigate", navigate);
    }
    return () => {
      delete asking[place];
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
      navigation?.removeEventListener("navigate", navigate);
    };
  }, [place, router]);
  return (
    go && (
      <LeaveDialog
        {...TEXTS[place]}
        onStay={() => setGo(undefined)}
        onLeave={() => {
          accepted.current = true;
          setGo(undefined);
          go.run();
        }}
      />
    )
  );
}

type DialogProps = { message: string; accept: string; onStay: () => void; onLeave: () => void };

function LeaveDialog({ message, accept, onStay, onLeave }: DialogProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const stay = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    stay.current?.focus();
    return () => element?.close();
  }, []);
  // Fuera del formulario, para no quedar dentro de su hoja.
  return createPortal(
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-message`}
      className="modal modal-middle p-3 backdrop:bg-black/35 backdrop:backdrop-blur-xs"
      // React los pasaría a la ventana que contiene el formulario.
      onClose={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onStay();
      }}
      onClick={(e) => e.target === e.currentTarget && onStay()}
    >
      <div className="modal-box flex max-w-md flex-col gap-5 rounded-2xl border border-base-300 p-5 shadow-2xl sm:p-6">
        <header className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-warning/10 text-warning"
          >
            <CircleHelp size={23} />
          </span>
          <h2 id={`${id}-title`} className="flex-1 self-center text-lg font-semibold">
            Cambios sin guardar
          </h2>
          <button
            type="button"
            aria-label="Cerrar diálogo"
            className="btn -mt-1 -mr-1 btn-circle opacity-60 btn-ghost btn-sm"
            onClick={onStay}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </header>
        <p id={`${id}-message`} className="text-sm leading-relaxed opacity-80">
          {message}
        </p>
        <footer className="flex flex-wrap justify-end gap-2 border-t border-base-300 pt-4">
          <button ref={stay} type="button" className="btn btn-ghost btn-sm" onClick={onStay}>
            Seguir editando
          </button>
          <button type="button" className="btn btn-sm btn-error" onClick={onLeave}>
            {accept}
          </button>
        </footer>
      </div>
    </dialog>,
    document.body,
  );
}
